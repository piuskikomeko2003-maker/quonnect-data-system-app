-- Migration: fail-closed day selection for multi-day ticket issuance
--
-- Root cause being fixed:
--   * register_paid_vendor_admin_multi(NULL/[]) expanded to EVERY day of a
--     multi-day edition. Any caller that lost the selected day (stale UI state,
--     old wrapper, direct RPC) could therefore issue 2 tickets for 2 days.
--   * register_paid_vendor_multi silently fell back to Day 1 when a link had no
--     allowed_day_ids. That can issue the wrong day, and it hides a broken link.
--   * register_paid_vendor_multi did not verify that the link belongs to the
--     edition supplied by the caller.
--
-- New rules:
--   * Multi-day editions REQUIRE an explicit day selection. NULL/empty throws.
--   * A single-day edition may omit the selection (there is only one day).
--   * Link registration only issues the days stored on the link, and rejects
--     links which have no days configured on a multi-day edition.
--   * (registration_id, edition_day_id) is explicitly UNIQUE, so one
--     registration + one day can never produce two tickets.
--
-- Additive and idempotent. Apply in the Supabase SQL editor / db push.

-- ---------------------------------------------------------------------------
-- 1. One ticket per registration per day (explicit unique constraint)
-- ---------------------------------------------------------------------------
-- The original migration already had UNIQUE(edition_day_id, registration_id).
-- This adds the inverse column order requested by the application contract and
-- removes any historical duplicates first (the earliest ticket is kept).
WITH ranked AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY registration_id, edition_day_id
      ORDER BY created_at, id
    ) AS rn
  FROM public.vendor_tickets
)
DELETE FROM public.vendor_tickets vt
USING ranked r
WHERE vt.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_tickets_registration_day
  ON public.vendor_tickets (registration_id, edition_day_id);

-- ---------------------------------------------------------------------------
-- 2. Public link registration: link days only, no guessing
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_paid_vendor_multi(
  p_token TEXT,
  p_edition_id UUID,
  p_phone TEXT,
  p_contact_name TEXT,
  p_business_name TEXT,
  p_category TEXT,
  p_email TEXT,
  p_amount_paid NUMERIC,
  p_payment_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.form_links%rowtype;
  v_vendor_id UUID;
  v_registration_id UUID;
  v_registration_created_at TIMESTAMPTZ;
  v_now TIMESTAMPTZ := now();
  v_phone TEXT := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_allowed UUID[];
  v_day_id UUID;
  v_primary public.vendor_tickets%rowtype;
  v_tickets JSONB;
BEGIN
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'Invalid registration link.' USING ERRCODE = 'P0001';
  END IF;
  IF p_edition_id IS NULL THEN
    RAISE EXCEPTION 'Missing event edition.' USING ERRCODE = 'P0001';
  END IF;
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'Phone number is required.' USING ERRCODE = 'P0001';
  END IF;

  -- Per-edition advisory lock: editions in different regions never contend.
  PERFORM pg_advisory_xact_lock(hashtext('register_paid_vendor'), hashtext(p_edition_id::text));

  SELECT * INTO v_link FROM public.form_links WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid registration link.' USING ERRCODE = 'P0001';
  END IF;
  IF v_link.form_slug <> 'paid_vendor_registration' THEN
    RAISE EXCEPTION 'Invalid registration link.' USING ERRCODE = 'P0001';
  END IF;
  -- A link may only ever redeem tickets inside its own edition.
  IF v_link.edition_id IS DISTINCT FROM p_edition_id THEN
    RAISE EXCEPTION 'Invalid registration link for this edition.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_vendor_id FROM public.vendors WHERE phone = v_phone LIMIT 1;
  IF v_vendor_id IS NULL THEN
    INSERT INTO public.vendors (business_name, contact_name, phone, email, category, is_active)
    VALUES (
      COALESCE(NULLIF(btrim(COALESCE(p_business_name, '')), ''),
               NULLIF(btrim(COALESCE(p_contact_name, '')), ''),
               'Unknown Vendor'),
      NULLIF(btrim(COALESCE(p_contact_name, '')), ''),
      v_phone,
      NULLIF(btrim(COALESCE(p_email, '')), ''),
      NULLIF(btrim(COALESCE(p_category, '')), ''),
      true
    )
    RETURNING id INTO v_vendor_id;
  ELSE
    UPDATE public.vendors
       SET business_name = COALESCE(NULLIF(btrim(COALESCE(p_business_name, '')), ''), business_name),
           contact_name  = COALESCE(NULLIF(btrim(COALESCE(p_contact_name, '')), ''), contact_name),
           email         = COALESCE(NULLIF(btrim(COALESCE(p_email, '')), ''), email),
           category      = COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), category),
           is_active     = true
     WHERE id = v_vendor_id;
  END IF;

  -- A consumed link can only ever be replayed by the same vendor.
  IF v_link.used_by_vendor_id IS NOT NULL AND v_link.used_by_vendor_id <> v_vendor_id THEN
    RAISE EXCEPTION 'This registration link has already been used and is closed.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT id, created_at INTO v_registration_id, v_registration_created_at
  FROM public.vendor_registrations
  WHERE market_day_id = p_edition_id AND vendor_id = v_vendor_id
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.vendor_registrations
      (market_day_id, vendor_id, amount_paid, payment_status, notes)
    VALUES
      (p_edition_id, v_vendor_id, COALESCE(p_amount_paid, 0),
       COALESCE(NULLIF(btrim(COALESCE(p_payment_status, '')), ''), 'paid'),
       NULL)
    RETURNING id, created_at INTO v_registration_id, v_registration_created_at;
  END IF;

  -- Expired links are rejected for new work. A vendor replaying their own
  -- already-used link may still recover/complete their existing tickets.
  IF v_link.expires_at IS NOT NULL AND v_link.expires_at <= v_now
     AND v_link.used_by_vendor_id IS NULL THEN
    RAISE EXCEPTION 'This registration link has already been used and is closed.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Resolve paid days from the LINK only. Never trust client-provided days.
  IF v_link.allowed_day_ids IS NULL OR cardinality(v_link.allowed_day_ids) = 0 THEN
    SELECT array_agg(ed.id ORDER BY ed.day_number)
      INTO v_allowed
      FROM public.edition_days ed
     WHERE ed.edition_id = p_edition_id;

    IF v_allowed IS NULL OR cardinality(v_allowed) = 0 THEN
      RAISE EXCEPTION 'This edition has no payable days configured.'
        USING ERRCODE = 'P0001';
    END IF;

    -- Empty means "the only day" on a one-day edition. On a multi-day edition
    -- it is a broken link: never guess Day 1 or issue every day.
    IF cardinality(v_allowed) > 1 THEN
      RAISE EXCEPTION 'This registration link has no paid days configured. Ask the organiser to generate a new link.'
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    SELECT array_agg(ed.id ORDER BY ed.day_number)
      INTO v_allowed
      FROM public.edition_days ed
     WHERE ed.edition_id = p_edition_id
       AND ed.id = ANY(v_link.allowed_day_ids);

    -- The link trigger already validates this; this is a second fail-closed
    -- guard so a legacy/partially migrated row can never issue extra days.
    IF v_allowed IS NULL
       OR cardinality(v_allowed) <> cardinality(v_link.allowed_day_ids) THEN
      RAISE EXCEPTION 'This registration link contains days outside its edition.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  FOREACH v_day_id IN ARRAY v_allowed LOOP
    PERFORM public.allocate_vendor_ticket(v_registration_id, p_edition_id, v_day_id);
  END LOOP;

  -- Mirror the lowest owned day into the legacy registration ticket fields,
  -- but only when that day is Day 1. Multi-day counters restart at 1 per day,
  -- so mirroring a Day 2 number into the edition-wide unique index would
  -- collide with Day 1 tickets.
  SELECT vt.* INTO v_primary
  FROM public.vendor_tickets vt
  JOIN public.edition_days ed ON ed.id = vt.edition_day_id
  WHERE vt.registration_id = v_registration_id
  ORDER BY ed.day_number
  LIMIT 1;

  IF v_primary.id IS NOT NULL THEN
    UPDATE public.vendor_registrations vr
       SET ticket_number = COALESCE(vr.ticket_number, v_primary.ticket_number),
           stall_number  = COALESCE(NULLIF(vr.stall_number, ''), v_primary.ticket_code),
           notes         = COALESCE(vr.notes, 'Ticket #' || v_primary.ticket_number),
           updated_at    = now()
     WHERE vr.id = v_registration_id
       AND (SELECT ed.day_number FROM public.edition_days ed WHERE ed.id = v_primary.edition_day_id) = 1;
  END IF;

  -- Consume the single-use link inside this same transaction as ticket
  -- creation. The row is already locked FOR UPDATE above, so concurrent
  -- submissions serialise and only one can observe used_at as NULL.
  UPDATE public.form_links fl
     SET expires_at        = v_now,
         used_at           = COALESCE(fl.used_at, v_now),
         ticket_number     = COALESCE(fl.ticket_number, v_primary.ticket_code),
         used_by_vendor_id = COALESCE(fl.used_by_vendor_id, v_vendor_id)
   WHERE fl.token = p_token;

  v_tickets := public.tickets_json_for_registration(v_registration_id);

  RETURN jsonb_build_object(
    'registration_id', v_registration_id,
    'registered_at', COALESCE(v_registration_created_at, v_now),
    'primary_ticket_number', v_primary.ticket_number,
    'primary_ticket_code', v_primary.ticket_code,
    'tickets', v_tickets
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Admin/quick-entry registration: explicit days are mandatory
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_paid_vendor_admin_multi(
  p_edition_id UUID,
  p_phone TEXT,
  p_contact_name TEXT,
  p_business_name TEXT,
  p_category TEXT,
  p_email TEXT,
  p_amount_paid NUMERIC,
  p_payment_status TEXT,
  p_day_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vendor_id UUID;
  v_registration_id UUID;
  v_registration_created_at TIMESTAMPTZ;
  v_phone TEXT := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_allowed UUID[];
  v_day_id UUID;
  v_primary public.vendor_tickets%rowtype;
  v_tickets JSONB;
  v_selected_count INTEGER;
BEGIN
  IF p_edition_id IS NULL THEN
    RAISE EXCEPTION 'Missing event edition.' USING ERRCODE = 'P0001';
  END IF;
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'Phone number is required.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('register_paid_vendor'), hashtext(p_edition_id::text));

  SELECT id INTO v_vendor_id FROM public.vendors WHERE phone = v_phone LIMIT 1;
  IF v_vendor_id IS NULL THEN
    INSERT INTO public.vendors (business_name, contact_name, phone, email, category, is_active)
    VALUES (
      COALESCE(NULLIF(btrim(COALESCE(p_business_name, '')), ''),
               NULLIF(btrim(COALESCE(p_contact_name, '')), ''),
               'Unknown Vendor'),
      NULLIF(btrim(COALESCE(p_contact_name, '')), ''),
      v_phone,
      NULLIF(btrim(COALESCE(p_email, '')), ''),
      NULLIF(btrim(COALESCE(p_category, '')), ''),
      true
    )
    RETURNING id INTO v_vendor_id;
  ELSE
    UPDATE public.vendors v
       SET business_name = COALESCE(NULLIF(btrim(COALESCE(p_business_name, '')), ''), v.business_name),
           contact_name  = COALESCE(NULLIF(btrim(COALESCE(p_contact_name, '')), ''), v.contact_name),
           email         = COALESCE(NULLIF(btrim(COALESCE(p_email, '')), ''), v.email),
           category      = COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), v.category),
           is_active     = true
     WHERE v.id = v_vendor_id;
  END IF;

  SELECT id, created_at INTO v_registration_id, v_registration_created_at
  FROM public.vendor_registrations
  WHERE market_day_id = p_edition_id AND vendor_id = v_vendor_id
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.vendor_registrations
      (market_day_id, vendor_id, amount_paid, payment_status, fee_source, notes)
    VALUES
      (p_edition_id, v_vendor_id, COALESCE(p_amount_paid, 0),
       COALESCE(NULLIF(btrim(COALESCE(p_payment_status, '')), ''), 'paid'),
       'standard', NULL)
    RETURNING id, created_at INTO v_registration_id, v_registration_created_at;
  ELSE
    UPDATE public.vendor_registrations vr
       SET amount_paid    = COALESCE(p_amount_paid, vr.amount_paid),
           payment_status = COALESCE(NULLIF(btrim(COALESCE(p_payment_status, '')), ''), vr.payment_status),
           updated_at     = now()
     WHERE vr.id = v_registration_id;
  END IF;

  IF p_day_ids IS NULL OR cardinality(p_day_ids) = 0 THEN
    SELECT array_agg(ed.id ORDER BY ed.day_number)
      INTO v_allowed
      FROM public.edition_days ed
     WHERE ed.edition_id = p_edition_id;

    IF v_allowed IS NULL OR cardinality(v_allowed) = 0 THEN
      RAISE EXCEPTION 'No valid edition days configured.' USING ERRCODE = 'P0001';
    END IF;

    -- Only a one-day edition may omit the day. Never expand a missing
    -- selection into every day of a multi-day edition.
    IF cardinality(v_allowed) > 1 THEN
      RAISE EXCEPTION 'Select at least one paid day for this vendor.'
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF array_position(p_day_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'One or more selected days are invalid.' USING ERRCODE = 'P0001';
    END IF;

    SELECT count(DISTINCT d) INTO v_selected_count
    FROM unnest(p_day_ids) AS d;

    SELECT array_agg(DISTINCT ed.id)
      INTO v_allowed
      FROM public.edition_days ed
     WHERE ed.edition_id = p_edition_id
       AND ed.id = ANY(p_day_ids);

    IF v_allowed IS NULL OR cardinality(v_allowed) <> v_selected_count THEN
      RAISE EXCEPTION 'One or more selected days do not belong to this edition.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  FOREACH v_day_id IN ARRAY v_allowed LOOP
    PERFORM public.allocate_vendor_ticket(v_registration_id, p_edition_id, v_day_id);
  END LOOP;

  SELECT vt.* INTO v_primary
  FROM public.vendor_tickets vt
  JOIN public.edition_days ed ON ed.id = vt.edition_day_id
  WHERE vt.registration_id = v_registration_id
  ORDER BY ed.day_number
  LIMIT 1;

  IF v_primary.id IS NOT NULL THEN
    UPDATE public.vendor_registrations vr
       SET ticket_number = COALESCE(vr.ticket_number, v_primary.ticket_number),
           stall_number  = COALESCE(NULLIF(vr.stall_number, ''), v_primary.ticket_code),
           notes         = COALESCE(vr.notes, 'Ticket #' || v_primary.ticket_number),
           updated_at    = now()
     WHERE vr.id = v_registration_id
       AND (SELECT ed.day_number FROM public.edition_days ed WHERE ed.id = v_primary.edition_day_id) = 1;
  END IF;

  v_tickets := public.tickets_json_for_registration(v_registration_id);

  RETURN jsonb_build_object(
    'registration_id', v_registration_id,
    'registered_at', COALESCE(v_registration_created_at, now()),
    'primary_ticket_number', v_primary.ticket_number,
    'primary_ticket_code', v_primary.ticket_code,
    'tickets', v_tickets
  );
END;
$$;

-- The legacy admin wrapper has no day parameter. For a multi-day edition it
-- now raises instead of quietly issuing every day.
CREATE OR REPLACE FUNCTION public.register_paid_vendor_admin(
  p_edition_id UUID,
  p_phone TEXT,
  p_contact_name TEXT,
  p_business_name TEXT,
  p_category TEXT,
  p_email TEXT,
  p_amount_paid NUMERIC,
  p_payment_status TEXT
)
RETURNS TABLE(ticket_number INTEGER, ticket_code TEXT, registered_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
  v_number INTEGER;
  v_code TEXT;
  v_registered_at TIMESTAMPTZ;
BEGIN
  v_result := public.register_paid_vendor_admin_multi(
    p_edition_id, p_phone, p_contact_name, p_business_name,
    p_category, p_email, p_amount_paid, p_payment_status, NULL
  );

  v_number := NULLIF(v_result->>'primary_ticket_number', '')::int;
  v_code := v_result->>'primary_ticket_code';
  v_registered_at := (v_result->>'registered_at')::timestamptz;

  IF v_number IS NULL THEN
    SELECT (t->>'ticket_number')::int, t->>'ticket_code'
      INTO v_number, v_code
      FROM jsonb_array_elements(COALESCE(v_result->'tickets', '[]'::jsonb)) t
     LIMIT 1;
  END IF;

  RETURN QUERY SELECT v_number, v_code, COALESCE(v_registered_at, now());
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_paid_vendor_multi(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT
) TO anon, authenticated, service_role;

-- Edition days are calendar dates, not instants. Keep this a DATE so a Kampala
-- (UTC+3) market day never shifts by one when read through UTC.
COMMENT ON COLUMN public.edition_days.event_date IS
  'Market-local calendar day (Africa/Kampala). Stored as DATE; never convert via new Date()/UTC.';

GRANT EXECUTE ON FUNCTION public.register_paid_vendor_admin_multi(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, UUID[]
) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.register_paid_vendor_admin(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT
) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
