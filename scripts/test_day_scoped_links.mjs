/**
 * Day-scoped single-use link test.
 *
 * Creates a temporary 2-day edition and verifies, for EACH day:
 *   1. A 1-day link submitted concurrently by many vendors issues exactly one
 *      ticket, for the correct day, per vendor.
 *   2. The SAME 1-day link submitted concurrently/repeatedly by the same vendor
 *      is idempotent: exactly one ticket row, same ticket id every time.
 *   3. A paid link with no allowed days on a multi-day edition fails instead of
 *      silently issuing Day 1.
 *   4. The admin RPC with NULL/empty day IDs fails instead of issuing all days.
 *
 * Usage: node scripts/test_day_scoped_links.mjs
 * Requires fix_day_scoped_ticket_issuance.sql to be applied.
 */
import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';

const env = {};
fs.readFileSync('.env.local', 'utf8')
  .split('\n')
  .forEach((line) => {
    const idx = line.indexOf('=');
    if (idx > 0) env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  });

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TAG = `day-scope-${Date.now()}`;
const created = { editions: [], vendors: [] };
const VENDORS_PER_DAY = Math.max(1, Number(process.env.DAY_LINK_VENDORS) || 10);
const CONCURRENCY = Math.max(1, Number(process.env.DAY_LINK_CONCURRENCY) || 20);
const SKIP_DB_GUARDS = process.env.DAY_LINK_SKIP_DB_GUARDS === '1';
let failures = 0;

function fail(msg) {
  failures += 1;
  console.error(`  ✗ ${msg}`);
}

function check(label, condition, detail = '') {
  console.log(`  ${condition ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!condition) fail(label);
}

/** Local calendar date (never UTC conversion) as YYYY-MM-DD. */
function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function makeTempEdition(regionId) {
  const day1Date = localDate(0);
  const day2Date = localDate(1);

  const { data, error } = await supabase
    .from('market_days')
    .insert({
      region_id: regionId,
      name: `${TAG} Market`,
      slug: `${TAG}-market`,
      edition: `${TAG} Edition`,
      event_date: day1Date,
      standard_fee: 20000,
      status: 'upcoming',
    })
    .select('id, name')
    .single();
  if (error) throw error;
  created.editions.push(data.id);

  const { error: dayErr } = await supabase.from('edition_days').upsert(
    [
      { edition_id: data.id, day_number: 1, event_date: day1Date, fee: 20000, label: 'Day 1' },
      { edition_id: data.id, day_number: 2, event_date: day2Date, fee: 25000, label: 'Day 2' },
    ],
    { onConflict: 'edition_id,day_number' }
  );
  if (dayErr) throw dayErr;

  const { data: days, error: readErr } = await supabase
    .from('edition_days')
    .select('id, day_number, event_date')
    .eq('edition_id', data.id)
    .order('day_number');
  if (readErr) throw readErr;

  return { edition: data, days };
}

async function makeLink(editionId, allowedDayIds, suffix) {
  const token = `${TAG}-${suffix}-${Math.random().toString(36).slice(2, 8)}`;
  const { error } = await supabase.from('form_links').insert({
    token,
    form_slug: 'paid_vendor_registration',
    edition_id: editionId,
    is_single_use: true,
    allowed_day_ids: allowedDayIds,
  });
  if (error) throw error;
  return token;
}

/** Bulk-create links so a 1,000-link test is one insert, not 1,000 inserts. */
async function makeLinks(editionId, allowedDayIds, suffix, count) {
  const rows = Array.from({ length: count }, (_, i) => ({
    token: `${TAG}-${suffix}-${i}-${Math.random().toString(36).slice(2, 8)}`,
    form_slug: 'paid_vendor_registration',
    edition_id: editionId,
    is_single_use: true,
    allowed_day_ids: allowedDayIds,
  }));
  const { error } = await supabase.from('form_links').insert(rows);
  if (error) throw error;
  return rows.map((row) => row.token);
}

function newPhone(seed) {
  return `+2567${String(Date.now()).slice(-5)}${String(seed).padStart(4, '0')}`;
}

async function register(token, edition, phone, name) {
  // Small retry only for transient network failures.
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabase.rpc('register_paid_vendor_multi', {
      p_token: token,
      p_edition_id: edition.id,
      p_phone: phone,
      p_contact_name: name,
      p_business_name: `${name} Crafts`,
      p_category: 'Crafts',
      p_email: '',
      p_amount_paid: 20000,
      p_payment_status: 'paid',
    });
    if (!error) {
      const row = Array.isArray(data) ? data[0] : data;
      return row;
    }
    lastErr = error;
    if (!String(error.message).toLowerCase().includes('fetch')) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(lastErr?.message || 'rpc failed');
}

async function ticketRows(registrationId, dayId) {
  const { data, error } = await supabase
    .from('vendor_tickets')
    .select('id, edition_day_id, ticket_number, ticket_code')
    .eq('registration_id', registrationId)
    .eq('edition_day_id', dayId);
  if (error) throw error;
  return data || [];
}

async function cleanup() {
  console.log('\nCleaning up test data...');
  for (const editionId of created.editions) {
    const regs = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error } = await supabase
        .from('vendor_registrations')
        .select('id, vendor_id')
        .eq('market_day_id', editionId)
        .range(from, from + 999);
      if (error) {
        console.error('Cleanup could not read test registrations:', error.message);
        break;
      }
      regs.push(...(page || []));
      if (!page || page.length < 1000) break;
    }
    const registrationIds = regs.map((r) => r.id);
    const vendorIds = [...new Set(regs.map((r) => r.vendor_id))];

    // Test rows only: the delete guard blocks paid/voided registrations.
    // Update in chunks so PostgREST never rejects an oversized `.in()` list.
    for (let i = 0; i < registrationIds.length; i += 100) {
      const { error } = await supabase
        .from('vendor_registrations')
        .update({ payment_status: 'pending' })
        .in('id', registrationIds.slice(i, i + 100));
      if (error) {
        console.error('Cleanup could not release test registrations:', error.message);
      }
    }

    await supabase.from('form_links').delete().eq('edition_id', editionId);
    const { error: editionError } = await supabase.from('market_days').delete().eq('id', editionId);
    if (editionError) {
      console.error('Cleanup could not delete test edition:', editionError.message);
      continue;
    }

    for (let i = 0; i < registrationIds.length; i += 200) {
      await supabase
        .from('vendor_registration_audit')
        .delete()
        .in('registration_id', registrationIds.slice(i, i + 200));
    }

    for (let i = 0; i < vendorIds.length; i += 100) {
      const chunk = vendorIds.slice(i, i + 100);
      const { data: stillUsed, error } = await supabase
        .from('vendor_registrations')
        .select('vendor_id')
        .in('vendor_id', chunk);
      if (error) continue;
      const used = new Set((stillUsed || []).map((r) => r.vendor_id));
      const orphanVendorIds = chunk.filter((id) => !used.has(id));
      if (orphanVendorIds.length) {
        await supabase.from('vendors').delete().in('id', orphanVendorIds);
      }
    }
  }
  console.log('Cleanup complete.');
}

async function main() {
  console.log('\n======================================================');
  console.log('DAY-SCOPED SINGLE-USE LINK TEST');
  console.log('======================================================');

  const { data: regions } = await supabase.from('regions').select('id').limit(1);
  if (!regions?.length) throw new Error('No regions found.');

  const { edition, days } = await makeTempEdition(regions[0].id);
  console.log(
    `Edition ${edition.id}: ` +
      days.map((d) => `Day ${d.day_number}=${d.event_date}`).join(' ')
  );

  // 1. Distinct vendor per link, all submitted concurrently, for each day.
  for (const day of days) {
    const tokens = await makeLinks(
      edition.id,
      [day.id],
      `d${day.day_number}-v`,
      VENDORS_PER_DAY
    );
    console.log(`\nDay ${day.day_number}: submitting ${tokens.length} single-day links (concurrency ${CONCURRENCY})...`);

    const jobs = tokens.map((token, i) => ({
      token,
      phone: newPhone(day.day_number * 10000 + i),
      name: `Day ${day.day_number} Vendor ${i}`,
    }));

    const results = await mapConcurrent(jobs, CONCURRENCY, (job) =>
      register(job.token, edition, job.phone, job.name)
    );

    // One query to verify every DB row instead of one query per vendor.
    const { data: allTickets, error: ticketError } = await supabase
      .from('vendor_tickets')
      .select('registration_id, edition_day_id')
      .eq('edition_id', edition.id);
    if (ticketError) throw ticketError;
    const rowCounts = new Map();
    for (const row of allTickets || []) {
      const key = `${row.registration_id}|${row.edition_day_id}`;
      rowCounts.set(key, (rowCounts.get(key) || 0) + 1);
    }

    let badCount = 0;
    let badDay = 0;
    let badRows = 0;
    for (const result of results) {
      const tickets = result?.tickets || [];
      if (tickets.length !== 1) badCount += 1;
      if (tickets.length === 1 && Number(tickets[0].day_number) !== day.day_number) badDay += 1;
      const rows = rowCounts.get(`${result.registration_id}|${day.id}`) || 0;
      if (rows !== 1) badRows += 1;
    }

    check(`Day ${day.day_number}: each concurrent 1-day link issued exactly 1 ticket`, badCount === 0, `bad=${badCount}/${results.length}`);
    check(`Day ${day.day_number}: every ticket is the correct day`, badDay === 0, `bad=${badDay}/${results.length}`);
    check(`Day ${day.day_number}: exactly one DB ticket row per registration/day`, badRows === 0, `bad=${badRows}/${results.length}`);
  }

  // 2. Same link, same vendor, concurrent + repeated submits, for each day.
  for (const day of days) {
    const token = await makeLink(edition.id, [day.id], `d${day.day_number}-repeat`);
    const phone = newPhone(30000 + day.day_number);
    const name = `Day ${day.day_number} Repeat Vendor`;

    const concurrent = await mapConcurrent(
      Array.from({ length: 6 }, (_, i) => i),
      6,
      () => register(token, edition, phone, name)
    );

    const ticketIds = new Set();
    const ticketCounts = new Set();
    for (const result of concurrent) {
      const tickets = result?.tickets || [];
      ticketCounts.add(tickets.length);
      if (tickets[0]) ticketIds.add(tickets[0].ticket_id);
    }

    check(`Day ${day.day_number}: concurrent repeat submits return exactly 1 ticket each`, [...ticketCounts].every((n) => n === 1), `counts=${[...ticketCounts].join(',')}`);
    check(`Day ${day.day_number}: concurrent repeat submits return the same ticket id`, ticketIds.size === 1, `ids=${ticketIds.size}`);

    const registrationId = concurrent[0]?.registration_id;
    const rows = await ticketRows(registrationId, day.id);
    check(`Day ${day.day_number}: repeat submits leave exactly 1 DB ticket row`, rows.length === 1, `rows=${rows.length}`);

    // Sequential repeated submit after the link has been consumed.
    const replay = await register(token, edition, phone, name);
    check(
      `Day ${day.day_number}: replay after success is idempotent`,
      replay?.tickets?.length === 1 && replay.tickets[0].ticket_id === [...ticketIds][0],
      `count=${replay?.tickets?.length}`
    );
  }

  if (!SKIP_DB_GUARDS) {
  // 3. Empty allowed_day_ids on a multi-day edition must fail, not guess Day 1.
  const emptyToken = await makeLink(edition.id, [], 'empty-days');
  const { error: emptyErr } = await supabase.rpc('register_paid_vendor_multi', {
    p_token: emptyToken,
    p_edition_id: edition.id,
    p_phone: newPhone(40000),
    p_contact_name: 'Empty Days',
    p_business_name: 'Empty Days',
    p_category: 'Crafts',
    p_email: '',
    p_amount_paid: 0,
    p_payment_status: 'paid',
  });
  check('Empty-day link is rejected on a multi-day edition', !!emptyErr, emptyErr?.message || 'no error');

  // 4. Admin RPC with NULL and empty day arrays must fail, not issue all days.
  for (const [label, dayIds] of [
    ['NULL', null],
    ['empty', []],
  ]) {
    const { error } = await supabase.rpc('register_paid_vendor_admin_multi', {
      p_edition_id: edition.id,
      p_phone: newPhone(41000 + (label === 'NULL' ? 0 : 1)),
      p_contact_name: `Admin ${label}`,
      p_business_name: `Admin ${label}`,
      p_category: 'Crafts',
      p_email: '',
      p_amount_paid: 0,
      p_payment_status: 'paid',
      p_day_ids: dayIds,
    });
    check(`Admin RPC rejects ${label} day selection on a multi-day edition`, !!error, error?.message || 'no error');
  }
  } else {
    console.log('\n(Skipping DB fail-closed checks; migration not applied yet.)');
  }

  console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .then(cleanup)
  .catch(async (err) => {
    console.error('Test error:', err);
    await cleanup();
    process.exitCode = 1;
  });
