-- Migration: allow 'voided' as a vendor registration payment status
--
-- Root cause being fixed:
--   `add_vendor_registration_voiding.sql` introduced the void/skip workflow and
--   the `void_vendor_registration` RPC, but the original
--   `vendor_registrations_payment_status_check` constraint still only allowed
--   unpaid/partial/paid/pending/waived. Every void attempt therefore failed with:
--
--     new row for relation "vendor_registrations" violates check constraint
--     "vendor_registrations_payment_status_check"
--
--   The UI surfaced this as "Voiding is not installed yet", even though the
--   function and audit table existed.
--
-- This keeps the status list in one place and is safe to re-run.

BEGIN;

ALTER TABLE public.vendor_registrations
  DROP CONSTRAINT IF EXISTS vendor_registrations_payment_status_check;

ALTER TABLE public.vendor_registrations
  ADD CONSTRAINT vendor_registrations_payment_status_check
  CHECK (
    payment_status = ANY (
      ARRAY['unpaid', 'partial', 'paid', 'pending', 'waived', 'voided']::text[]
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
