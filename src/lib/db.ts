import Dexie from 'dexie';
import { withTimeout } from './async';

export interface Submission {
  id: string;
  token: string;
  form_slug: string;
  edition_id: string;
  data: Record<string, string>;
  status: 'pending' | 'synced';
  created_at: Date;
}

export interface CachedSchema {
  id?: number;
  token: string;
  edition_id: string;
  form_slug: string;
  link_data: unknown;
  edition: unknown;
  questions: unknown[];
  sections: unknown[];
  question_logic: unknown[];
  section_logic: unknown[];
  prefill_defaults?: Record<string, string>;
  cached_at: Date;
}

class OfflineDB extends Dexie {
  submissions!: Dexie.Table<Submission, string>;
  cached_schemas!: Dexie.Table<CachedSchema, number>;

  constructor() {
    super('QuonnectOfflineDB');
    this.version(1).stores({
      submissions: 'id, token, status, created_at',
      cached_schemas: '++id, token',
    });
    this.version(2).stores({
      submissions: 'id, token, status, created_at, [status+token]',
      cached_schemas: '++id, token',
    });
  }
}

/** IndexedDB is not always available (Private Browsing, Lockdown Mode, in-app WebViews). */
const DB_TIMEOUT_MS = 8_000;

/**
 * In-memory mirror. It is written first and read last, so a blocked or hung
 * IndexedDB never prevents a collector from saving or syncing entries during
 * the current session.
 */
const memorySubmissions = new Map<string, Submission>();
const memorySchemas = new Map<string, CachedSchema>();
let memorySchemaSeq = 0;

let dbInstance: OfflineDB | null | undefined;

function getDb(): OfflineDB | null {
  if (dbInstance !== undefined) return dbInstance;
  try {
    if (typeof indexedDB === 'undefined') {
      dbInstance = null;
      return dbInstance;
    }
    dbInstance = new OfflineDB();
  } catch (error) {
    console.warn('IndexedDB unavailable — using in-memory storage:', error);
    dbInstance = null;
  }
  return dbInstance;
}

async function attemptDb<T>(
  label: string,
  operation: (database: OfflineDB) => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false }> {
  const database = getDb();
  if (!database) return { ok: false };
  try {
    const value = await withTimeout(operation(database), DB_TIMEOUT_MS, label);
    return { ok: true, value };
  } catch (error) {
    console.warn(`${label} failed — falling back to in-memory storage:`, error);
    return { ok: false };
  }
}

function mergeSubmissions(...groups: Submission[][]): Submission[] {
  const merged = new Map<string, Submission>();
  for (const group of groups) {
    for (const submission of group) merged.set(submission.id, submission);
  }
  return Array.from(merged.values());
}

export async function saveSubmission(submission: Submission): Promise<void> {
  // Memory first: even if IndexedDB hangs, this submission is available to the
  // current session until it syncs.
  memorySubmissions.set(submission.id, submission);
  await attemptDb('saveSubmission', (database) => database.submissions.put(submission));
}

export async function getPendingSubmissions(token?: string): Promise<Submission[]> {
  const query = async (database: OfflineDB): Promise<Submission[]> =>
    token
      ? database.submissions.where({ status: 'pending', token }).toArray()
      : database.submissions.where({ status: 'pending' }).toArray();

  const result = await attemptDb('getPendingSubmissions', query);
  const memory = Array.from(memorySubmissions.values()).filter(
    (submission) =>
      submission.status === 'pending' && (!token || submission.token === token)
  );

  if (!result.ok) return memory;

  // Memory wins for rows present in both stores.
  return mergeSubmissions(result.value, memory).filter(
    (submission) => submission.status === 'pending'
  );
}

export async function getSubmissionCounts(token: string): Promise<{
  pending: number;
  synced: number;
}> {
  const result = await attemptDb('getSubmissionCounts', (database) =>
    database.submissions.where({ token }).toArray()
  );
  const memory = Array.from(memorySubmissions.values()).filter(
    (submission) => submission.token === token
  );
  const all = mergeSubmissions(result.ok ? result.value : [], memory);

  return {
    pending: all.filter((submission) => submission.status === 'pending').length,
    synced: all.filter((submission) => submission.status === 'synced').length,
  };
}

export async function markSynced(submissionId: string): Promise<void> {
  const existing = memorySubmissions.get(submissionId);
  if (existing) {
    memorySubmissions.set(submissionId, { ...existing, status: 'synced' });
  }
  await attemptDb('markSynced', (database) =>
    database.submissions.update(submissionId, { status: 'synced' })
  );
}

export async function cacheSchema(
  schema: Omit<CachedSchema, 'id' | 'cached_at'>
): Promise<void> {
  const cached: CachedSchema = {
    ...schema,
    id: ++memorySchemaSeq,
    cached_at: new Date(),
  };
  memorySchemas.set(schema.token, cached);

  await attemptDb('cacheSchema', async (database) => {
    await database.cached_schemas.where({ token: schema.token }).delete();
    return database.cached_schemas.add(cached);
  });
}

export async function getCachedSchema(token: string): Promise<CachedSchema | undefined> {
  const result = await attemptDb('getCachedSchema', (database) =>
    database.cached_schemas.where({ token }).first()
  );
  if (result.ok && result.value) return result.value;
  return memorySchemas.get(token);
}
