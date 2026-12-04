import type { SupabaseClient } from '@supabase/supabase-js';
import { formatTicketCode } from '@/utils/ticket';

export interface TicketData {
  ticketId?: string;
  dayId?: string;
  dayNumber?: number;
  dayLabel?: string;
  dayDate?: string;
  ticketNumber: number;
  ticketCode: string;
  editionName: string;
  vendorName: string;
  businessName?: string;
  phone: string;
  category?: string;
  amountPaid?: number;
  paymentStatus?: string;
  registeredAt: string;
  /** All day tickets issued by this registration (multi-day editions). */
  tickets?: TicketData[];
}

interface TicketJson {
  ticket_id?: string;
  day_id?: string;
  day_number?: number;
  day_label?: string;
  event_date?: string;
  ticket_number?: number | string;
  ticket_code?: string;
  fee?: number;
}

interface MultiRpcResult {
  registration_id?: string;
  registered_at?: string;
  primary_ticket_number?: number | string;
  primary_ticket_code?: string;
  tickets?: TicketJson[];
}

export interface PaidAnswers {
  [key: string]: string | undefined;
}

export interface PaidFields {
  phone: string;
  contactName: string;
  businessName: string;
  category: string;
  email: string;
  amountPaid: number;
  paymentStatus: string;
}

interface TicketRow {
  ticket_number: number | string | null;
  ticket_code: string | null;
  registered_at: string | null;
}

function isMissingRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message || '';
  return (
    error.code === 'PGRST202' ||
    msg.includes('Could not find the function') ||
    msg.includes('does not exist')
  );
}

function isBusinessError(message: string): boolean {
  return (
    message.includes('already been used') ||
    message.includes('Invalid registration link') ||
    message.includes('Phone number is required') ||
    message.includes('Missing event edition') ||
    message.includes('Select at least one paid day') ||
    message.includes('no paid days configured') ||
    message.includes('no payable days configured') ||
    message.includes('days outside its edition') ||
    message.includes('do not belong to this edition')
  );
}

export function extractPaidFields(answers: PaidAnswers): PaidFields {
  const parsedAmount = answers.amount_paid ? parseFloat(answers.amount_paid) : 0;
  return {
    phone: answers.phone || answers.phone_number || '',
    contactName: answers.contact_name || answers.full_name || answers.name || '',
    businessName: answers.business_name || '',
    category: answers.category || answers.business_category || '',
    email: answers.email || '',
    amountPaid: Number.isFinite(parsedAmount) ? parsedAmount : 0,
    paymentStatus: answers.payment_status || 'paid',
  };
}

/**
 * Fail-closed pre-check before the RPC. The database is still authoritative,
 * but this prevents a broken/empty link from ever reaching the allocation
 * function on a multi-day edition (even on a database where the latest
 * migration has not been applied yet).
 */
export async function assertLinkDayScope(
  supabase: SupabaseClient,
  token: string,
  editionId: string
): Promise<void> {
  const { data: link, error } = await supabase
    .from('form_links')
    .select('edition_id, form_slug, allowed_day_ids')
    .eq('token', token)
    .maybeSingle();

  if (error || !link) {
    throw new Error('Invalid registration link.');
  }
  if (link.form_slug !== 'paid_vendor_registration') {
    throw new Error('Invalid registration link.');
  }
  if (link.edition_id !== editionId) {
    throw new Error('Invalid registration link for this edition.');
  }

  const allowed = (link.allowed_day_ids || []) as string[];
  if (allowed.length === 0) {
    const { data: days, error: dayError } = await supabase
      .from('edition_days')
      .select('id')
      .eq('edition_id', editionId)
      .limit(2);
    if (dayError) {
      throw new Error('Could not verify the paid days for this link. Please retry.');
    }
    if ((days || []).length > 1) {
      throw new Error(
        'This registration link has no paid days configured. Ask the organiser to generate a new link.'
      );
    }
  }
}

export function buildTicketData(
  row: TicketRow,
  fields: PaidFields,
  editionName: string
): TicketData {
  const num = Number(row.ticket_number) || 1;
  return {
    ticketNumber: num,
    ticketCode: row.ticket_code || formatTicketCode(num),
    editionName: editionName || 'Event Edition',
    vendorName: fields.contactName,
    businessName: fields.businessName,
    phone: fields.phone,
    category: fields.category,
    amountPaid: fields.amountPaid,
    paymentStatus: fields.paymentStatus,
    registeredAt: row.registered_at || new Date().toISOString(),
  };
}

function buildTicketFromJson(
  ticket: TicketJson,
  fields: PaidFields,
  editionName: string,
  registeredAt: string
): TicketData {
  const num = Number(ticket.ticket_number) || 1;
  return {
    ticketId: ticket.ticket_id,
    dayId: ticket.day_id,
    dayNumber: ticket.day_number,
    dayLabel: ticket.day_label,
    dayDate: ticket.event_date,
    ticketNumber: num,
    ticketCode: ticket.ticket_code || formatTicketCode(num),
    editionName: editionName || 'Event Edition',
    vendorName: fields.contactName,
    businessName: fields.businessName,
    phone: fields.phone,
    category: fields.category,
    amountPaid: fields.amountPaid,
    paymentStatus: fields.paymentStatus,
    registeredAt,
  };
}

/** Parse the JSONB result of the multi-day RPC into the app's ticket model. */
export function buildMultiTicketData(
  result: MultiRpcResult,
  fields: PaidFields,
  editionName: string
): TicketData {
  const registeredAt = result.registered_at || new Date().toISOString();
  const tickets = (result.tickets || []).map((t) =>
    buildTicketFromJson(t, fields, editionName, registeredAt)
  );

  if (tickets.length === 0) {
    return buildTicketData(
      {
        ticket_number: result.primary_ticket_number ?? 1,
        ticket_code: result.primary_ticket_code ?? null,
        registered_at: registeredAt,
      },
      fields,
      editionName
    );
  }

  const primary = tickets[0];
  return { ...primary, tickets };
}

/**
 * Atomically register a paid vendor and issue exactly the tickets for the days
 * stored on the link. The database function locks the link row, validates the
 * link belongs to this edition, reads `allowed_day_ids`, consumes the link and
 * allocates tickets in ONE transaction.
 *
 * There is deliberately no client-side "guess the days" fallback: if the
 * day-aware RPC is unavailable we fail closed instead of issuing a legacy
 * ticket with an unknown day.
 *
 * Idempotent: calling this again for the same link + vendor returns their
 * original tickets; UNIQUE(registration_id, edition_day_id) prevents two
 * tickets for the same paid day even under concurrent submissions.
 */
export async function registerPaidVendorAtomic(
  supabase: SupabaseClient,
  params: {
    token: string;
    editionId: string;
    editionName: string;
    answers: PaidAnswers;
  }
): Promise<TicketData> {
  const { token, editionId, editionName, answers } = params;
  const fields = extractPaidFields(answers);

  await assertLinkDayScope(supabase, token, editionId);

  const { data: multiData, error: multiError } = await supabase.rpc('register_paid_vendor_multi', {
    p_token: token,
    p_edition_id: editionId,
    p_phone: fields.phone,
    p_contact_name: fields.contactName,
    p_business_name: fields.businessName,
    p_category: fields.category,
    p_email: fields.email,
    p_amount_paid: fields.amountPaid,
    p_payment_status: fields.paymentStatus,
  });

  if (multiError) {
    if (isBusinessError(multiError.message || '')) {
      throw new Error(multiError.message);
    }
    if (isMissingRpc(multiError)) {
      throw new Error(
        'Day-scoped ticket issuance is not available. Apply the latest database migration and retry.'
      );
    }
    throw new Error(multiError.message || 'Ticket service temporarily unavailable.');
  }

  const result = (Array.isArray(multiData) ? multiData[0] : multiData) as MultiRpcResult | null;
  if (!result || !Array.isArray(result.tickets) || result.tickets.length === 0) {
    throw new Error('Ticket service returned no tickets. Please retry.');
  }

  return buildMultiTicketData(result, fields, editionName);
}
