// Regression guards for day-scoped ticket issuance.
//
//   npm run test:day-scope
//
// These are fast static checks. The real DB behaviour (concurrent + repeated
// submissions) is exercised by scripts/test_day_scoped_links.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('migration makes registration + day unique', () => {
  const sql = read('supabase/migrations/fix_day_scoped_ticket_issuance.sql');

  assert.match(
    sql,
    /CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_tickets_registration_day\s+ON public\.vendor_tickets \(registration_id, edition_day_id\)/s
  );
});

test('link RPC never falls back to every day or Day 1 on a multi-day edition', () => {
  const sql = read('supabase/migrations/fix_day_scoped_ticket_issuance.sql');

  assert.match(sql, /IF cardinality\(v_allowed\) > 1 THEN/);
  assert.match(sql, /This registration link has no paid days configured/);
  assert.match(sql, /v_link\.edition_id IS DISTINCT FROM p_edition_id/);
  // The old Day-1-only fallback (`AND ed.day_number = 1`) must be gone from
  // the link path.
  assert.doesNotMatch(sql, /WHERE ed\.edition_id = p_edition_id AND ed\.day_number = 1/);
});

test('admin RPC throws instead of expanding NULL/empty days to all days', () => {
  const sql = read('supabase/migrations/fix_day_scoped_ticket_issuance.sql');

  assert.match(sql, /Select at least one paid day for this vendor/);
  assert.match(sql, /One or more selected days do not belong to this edition/);
});

test('client never strips allowed_day_ids as a fallback', () => {
  const page = read('src/app/page.tsx');

  assert.doesNotMatch(page, /delete linkPayload\.allowed_day_ids/);
  assert.match(page, /editionDaysEditionId !== activeEdition\.id/);
  // Multi-day editions must start with no implicit "all days" selection.
  assert.match(page, /Start with NO days selected/);
});

test('quick-entry form has a synchronous double-submit guard', () => {
  const form = read('src/components/forms/DynamicQuickEntryForm.tsx');

  assert.match(form, /const submittingRef = useRef\(false\)/);
  assert.match(form, /if \(submittingRef\.current\) return/);
  assert.match(form, /submittingRef\.current = true/);
});

test('paid registration has no non-transactional legacy ticket fallback', () => {
  const lib = read('src/lib/paidRegistration.ts');
  const api = read('src/app/api/collect/paid-register/route.ts');

  assert.doesNotMatch(lib, /registerPaidVendorAtomic[\s\S]*legacyRegisterPaidVendor/);
  assert.doesNotMatch(lib, /legacyRegisterPaidVendor/);
  assert.doesNotMatch(api, /OPTION B: Legacy fallback/);
  assert.match(api, /Day-scoped ticket issuance is not available/);
});

test('app pre-validates link day scope before ticket allocation', () => {
  const lib = read('src/lib/paidRegistration.ts');
  const api = read('src/app/api/collect/paid-register/route.ts');

  assert.match(lib, /export async function assertLinkDayScope/);
  assert.match(lib, /allowed\.length === 0/);
  assert.match(lib, /days \|\| \[\]\)\.length > 1/);
  assert.match(api, /await assertLinkDayScope\(serviceClient, token, edition_id\)/);
});
