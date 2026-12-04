/**
 * Runtime polyfills for older iOS/Safari (iOS 14+).
 *
 * Next.js transpiles *syntax* down to the Browserslist target, but it does not
 * add polyfills for missing built-ins. The Next 16 runtime and our own code use
 * several APIs that only exist in newer WebKit releases. On an older iPhone or
 * iPad those calls would throw before React can hydrate, leaving the server
 * rendered loading spinner on screen forever.
 *
 * This module is imported from instrumentation-client.ts so it runs after the
 * document loads and before React hydration.
 */

type AnyRecord = Record<string, unknown>;

function define<T extends object>(target: T, key: string, value: unknown): void {
  if (key in target) return;
  try {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } catch {
    // Some hosts expose non-configurable globals; ignore rather than crash boot.
  }
}

function addPrototypeMethod(target: { prototype: object }, key: string, value: unknown): void {
  define(target.prototype, key, value);
}

/* -------------------------------------------------------------------------- */
/* Object.hasOwn (Safari 15.4+)                                               */
/* -------------------------------------------------------------------------- */
if (typeof (Object as unknown as AnyRecord).hasOwn !== 'function') {
  define(Object, 'hasOwn', (object: unknown, property: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(object, property)
  );
}

/* -------------------------------------------------------------------------- */
/* Array.prototype.at / findLast / findLastIndex (Safari 15.4+)               */
/* -------------------------------------------------------------------------- */
if (typeof (Array.prototype as unknown as AnyRecord).at !== 'function') {
  addPrototypeMethod(Array, 'at', function at(this: unknown[], index: number) {
    const length = this.length;
    let relativeIndex = Math.trunc(index) || 0;
    if (relativeIndex < 0) relativeIndex += length;
    return relativeIndex < 0 || relativeIndex >= length ? undefined : this[relativeIndex];
  });
}

if (typeof (Array.prototype as unknown as AnyRecord).findLast !== 'function') {
  addPrototypeMethod(
    Array,
    'findLast',
    function findLast<T>(
      this: T[],
      predicate: (value: T, index: number, array: T[]) => boolean,
      thisArg?: unknown
    ): T | undefined {
      for (let i = this.length - 1; i >= 0; i -= 1) {
        if (predicate.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    }
  );
}

if (typeof (Array.prototype as unknown as AnyRecord).findLastIndex !== 'function') {
  addPrototypeMethod(
    Array,
    'findLastIndex',
    function findLastIndex<T>(
      this: T[],
      predicate: (value: T, index: number, array: T[]) => boolean,
      thisArg?: unknown
    ): number {
      for (let i = this.length - 1; i >= 0; i -= 1) {
        if (predicate.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    }
  );
}

/* -------------------------------------------------------------------------- */
/* String.prototype.replaceAll (Safari 13.1+ but absent on some older engines) */
/* -------------------------------------------------------------------------- */
if (typeof (String.prototype as unknown as AnyRecord).replaceAll !== 'function') {
  addPrototypeMethod(
    String,
    'replaceAll',
    function replaceAll(
      this: string,
      searchValue: string | RegExp,
      replaceValue: string | ((substring: string, ...args: unknown[]) => string)
    ): string {
      if (searchValue instanceof RegExp && !searchValue.global) {
        throw new TypeError('replaceAll called with a non-global RegExp argument');
      }
      if (searchValue instanceof RegExp) {
        return this.replace(searchValue, replaceValue as string);
      }
      return this.split(searchValue).join(
        typeof replaceValue === 'function'
          ? replaceValue(searchValue)
          : replaceValue
      );
    }
  );
}

/* -------------------------------------------------------------------------- */
/* Promise.withResolvers (Safari 17.4+)                                       */
/* -------------------------------------------------------------------------- */
if (typeof (Promise as unknown as AnyRecord).withResolvers !== 'function') {
  define(Promise, 'withResolvers', function withResolvers<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  });
}

/* -------------------------------------------------------------------------- */
/* URL.canParse (Safari 16.4+)                                                */
/* -------------------------------------------------------------------------- */
if (typeof (URL as unknown as AnyRecord).canParse !== 'function') {
  define(URL, 'canParse', function canParse(url: string | URL, base?: string | URL) {
    try {
      // The URL constructor is the actual parser; throwing means invalid.
      new URL(url, base);
      return true;
    } catch {
      return false;
    }
  });
}

/* -------------------------------------------------------------------------- */
/* crypto.randomUUID (Safari 15.4+, secure contexts only)                     */
/* -------------------------------------------------------------------------- */
function randomUuid(): string {
  const cryptoObject =
    typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;

  if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObject.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Last-resort fallback for non-secure contexts where crypto is unavailable.
  // IDs only need to be unique within one device's queued submissions.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

if (typeof globalThis.crypto === 'undefined') {
  try {
    // defineProperty avoids a hard assignment failure in locked-down WebViews.
    Object.defineProperty(globalThis, 'crypto', {
      value: { randomUUID: randomUuid },
      configurable: true,
      writable: true,
    });
  } catch {
    // If crypto cannot be defined the app still works on modern devices.
  }
} else if (typeof globalThis.crypto.randomUUID !== 'function') {
  define(globalThis.crypto, 'randomUUID', randomUuid);
}

/* -------------------------------------------------------------------------- */
/* structuredClone (Safari 15.4+)                                             */
/* -------------------------------------------------------------------------- */
if (typeof globalThis.structuredClone !== 'function') {
  const cloneValue = (value: unknown, seen: WeakMap<object, unknown>): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof Date) return new Date(value.getTime());
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (value instanceof ArrayBuffer) return value.slice(0);
    if (ArrayBuffer.isView(value)) {
      const sourceBuffer = value.buffer;
      const clonedBuffer =
        sourceBuffer instanceof ArrayBuffer
          ? sourceBuffer.slice(0)
          : (new Uint8Array(sourceBuffer as ArrayBufferLike).slice().buffer as ArrayBuffer);
      if (value instanceof DataView) {
        return new DataView(clonedBuffer, value.byteOffset, value.byteLength);
      }
      return new (value.constructor as new (buffer: ArrayBuffer) => unknown)(clonedBuffer);
    }

    const cached = seen.get(value as object);
    if (cached !== undefined) return cached;

    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      seen.set(value, copy);
      for (const item of value) copy.push(cloneValue(item, seen));
      return copy;
    }

    if (value instanceof Map) {
      const copy = new Map();
      seen.set(value, copy);
      value.forEach((mapValue, mapKey) => {
        copy.set(cloneValue(mapKey, seen), cloneValue(mapValue, seen));
      });
      return copy;
    }

    if (value instanceof Set) {
      const copy = new Set();
      seen.set(value, copy);
      value.forEach((setValue) => copy.add(cloneValue(setValue, seen)));
      return copy;
    }

    const copy: AnyRecord = {};
    seen.set(value, copy);
    for (const key of Object.keys(value as AnyRecord)) {
      copy[key] = cloneValue((value as AnyRecord)[key], seen);
    }
    return copy;
  };

  define(globalThis, 'structuredClone', (value: unknown) => cloneValue(value, new WeakMap()));
}

export {};
