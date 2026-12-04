import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service';
import { assertLinkDayScope, buildMultiTicketData } from '@/lib/paidRegistration';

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

function isMissingRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message || '';
  return (
    error.code === 'PGRST202' ||
    msg.includes('Could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token, edition_id, answers } = body;

    if (!token || !edition_id || !answers) {
      return NextResponse.json(
        { error: 'Missing required parameters (token, edition_id, answers)' },
        { status: 400 }
      );
    }

    const serviceClient = createServiceClient();

    // Fail closed before allocation: the link must belong to this edition and,
    // on a multi-day edition, must explicitly carry its paid days.
    try {
      await assertLinkDayScope(serviceClient, token, edition_id);
    } catch (scopeError) {
      const message = scopeError instanceof Error ? scopeError.message : 'Invalid registration link.';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const phone = answers.phone || answers.phone_number || '';
    const contactName = answers.contact_name || answers.full_name || answers.name || '';
    const businessName = answers.business_name || '';
    const category = answers.category || answers.business_category || '';
    const email = answers.email || '';
    const parsedAmount = answers.amount_paid ? parseFloat(answers.amount_paid) : 0;
    const amountPaid = Number.isFinite(parsedAmount) ? parsedAmount : 0;
    const paymentStatus = answers.payment_status || 'paid';

    // The ONLY day source is the link's allowed_day_ids, read and validated
    // inside this transaction. The request body cannot choose days.
    const { data: multiData, error: multiError } = await serviceClient.rpc('register_paid_vendor_multi', {
      p_token: token,
      p_edition_id: edition_id,
      p_phone: phone,
      p_contact_name: contactName,
      p_business_name: businessName,
      p_category: category,
      p_email: email,
      p_amount_paid: amountPaid,
      p_payment_status: paymentStatus,
    });

    if (multiError) {
      if (isBusinessError(multiError.message || '')) {
        return NextResponse.json({ error: multiError.message }, { status: 400 });
      }
      if (isMissingRpc(multiError)) {
        console.error('register_paid_vendor_multi is missing:', multiError);
        return NextResponse.json(
          { error: 'Day-scoped ticket issuance is not available. Apply the latest database migration and retry.' },
          { status: 503 }
        );
      }
      console.error('register_paid_vendor_multi RPC failed:', multiError);
      return NextResponse.json(
        { error: 'Ticket service temporarily unavailable. Please retry.' },
        { status: 503 }
      );
    }

    const result = (Array.isArray(multiData) ? multiData[0] : multiData) as any;
    if (!result || !Array.isArray(result.tickets) || result.tickets.length === 0) {
      console.error('register_paid_vendor_multi returned no tickets:', result);
      return NextResponse.json(
        { error: 'Ticket service returned no tickets. Please retry.' },
        { status: 503 }
      );
    }

    const ticketData = buildMultiTicketData(
      result,
      {
        phone,
        contactName,
        businessName,
        category,
        email,
        amountPaid,
        paymentStatus,
      },
      body.edition_name || 'Event Edition'
    );

    return NextResponse.json({ success: true, ticketData });
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : 'Failed to process paid registration';
    console.error('API paid-register error:', errMsg);
    return NextResponse.json({ error: errMsg }, { status: 500 });
  }
}
