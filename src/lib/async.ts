/**
 * Small async utilities used by the field-collection sync flow.
 *
 * iOS Safari can leave a fetch, IndexedDB request, or auth call pending
 * indefinitely (private browsing, Lockdown Mode, in-app browsers, a stalled
 * network handover). Every user-facing wait must therefore have a deadline so
 * the UI can show an error and a Retry button instead of spinning forever.
 */

export const DEFAULT_SYNC_TIMEOUT_MS = 15_000;

export class TimeoutError extends Error {
  readonly isTimeout = true;

  constructor(label = 'Operation', timeoutMs = DEFAULT_SYNC_TIMEOUT_MS) {
    super(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'TimeoutError';
  }
}

export function isTimeoutError(error: unknown): error is TimeoutError {
  return (
    error instanceof TimeoutError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { isTimeout?: unknown }).isTimeout === true)
  );
}

export function errorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

/**
 * Race a promise against a deadline. The underlying operation is not cancelled
 * (not every Supabase/IndexedDB call exposes an abort signal), but the caller
 * is guaranteed to settle so the loading state always ends.
 */
export function withTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs: number = DEFAULT_SYNC_TIMEOUT_MS,
  label = 'Operation'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new TimeoutError(label, timeoutMs));
    }, timeoutMs);

    Promise.resolve(operation).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * fetch() with both an AbortController deadline and a Promise.race deadline.
 * AbortController is best effort; older WebKit versions still reject via the
 * race even if abort is ignored.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_SYNC_TIMEOUT_MS,
  label = 'Network request'
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return withTimeout(fetch(input, init), timeoutMs, label);
  }

  const controller = new AbortController();
  const callerSignal = init.signal;
  let abortListener: (() => void) | null = null;

  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else {
      abortListener = () => controller.abort();
      callerSignal.addEventListener('abort', abortListener, { once: true });
    }
  }

  const request = fetch(input, { ...init, signal: controller.signal });

  try {
    return await withTimeout(request, timeoutMs, label);
  } finally {
    // Free the timer created by withTimeout and detach the caller listener.
    if (abortListener && callerSignal) {
      callerSignal.removeEventListener('abort', abortListener);
    }
  }
}
