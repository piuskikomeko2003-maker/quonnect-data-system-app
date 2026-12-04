/**
 * Safe wrappers around Web Storage.
 *
 * Safari Private Browsing, Lockdown Mode, and some in-app WebViews throw on
 * `localStorage` access itself (not only on writes). Every read/write in the app
 * goes through here so a blocked storage API can never crash a page render or
 * an effect.
 */

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memory = new Map<string, string>();

function resolveStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    const storage = window.localStorage;
    // Safari can expose localStorage but throw on the first access.
    const probe = '__quonnect_storage_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

let cachedStorage: StorageLike | null | undefined;

function storage(): StorageLike | null {
  if (cachedStorage === undefined) cachedStorage = resolveStorage();
  return cachedStorage;
}

export function safeStorageGet(key: string): string | null {
  const target = storage();
  if (target) {
    try {
      return target.getItem(key);
    } catch {
      // Fall through to the in-memory mirror.
    }
  }
  return memory.get(key) ?? null;
}

export function safeStorageSet(key: string, value: string): void {
  memory.set(key, value);
  const target = storage();
  if (!target) return;
  try {
    target.setItem(key, value);
  } catch {
    // Memory mirror already holds the value for this session.
  }
}

export function safeStorageRemove(key: string): void {
  memory.delete(key);
  const target = storage();
  if (!target) return;
  try {
    target.removeItem(key);
  } catch {
    // Nothing else to do.
  }
}

export function safeStorageJsonGet<T>(key: string): T | null {
  const raw = safeStorageGet(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function safeStorageJsonSet(key: string, value: unknown): void {
  try {
    safeStorageSet(key, JSON.stringify(value));
  } catch {
    // Non-serialisable value; keep the previous entry.
  }
}
