// Runs after the document loads and before React hydration. Polyfills must be
// installed first so older iOS/Safari WebKit does not throw while parsing and
// booting the Next.js runtime.
import '@/lib/polyfills';

/* -------------------------------------------------------------------------- */
/* On-device diagnostics                                                      */
/* -------------------------------------------------------------------------- */

interface CapturedError {
  kind: string;
  message: string;
  detail?: string;
  at: string;
}

declare global {
  interface Window {
    __QUONNECT_ERRORS__?: CapturedError[];
  }
}

const errors: CapturedError[] = [];
window.__QUONNECT_ERRORS__ = errors;

const params =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
const debugEnabled = params?.get('debug') === '1';

function describe(value: unknown): string {
  if (value instanceof Error) {
    return value.stack || `${value.name}: ${value.message}`;
  }
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ensureOverlay(): { panel: HTMLElement; body: HTMLElement } | null {
  if (!debugEnabled || typeof document === 'undefined') return null;

  let panel = document.getElementById('quonnect-debug-overlay');
  if (panel) {
    return {
      panel,
      body: panel.querySelector('[data-debug-body]') as HTMLElement,
    };
  }

  panel = document.createElement('div');
  panel.id = 'quonnect-debug-overlay';
  panel.setAttribute(
    'style',
    [
      'position:fixed',
      'left:8px',
      'right:8px',
      'bottom:8px',
      'z-index:2147483647',
      'max-height:55vh',
      'overflow:auto',
      'background:rgba(17,24,39,0.97)',
      'color:#f9fafb',
      'font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace',
      'border:1px solid rgba(248,113,113,0.7)',
      'border-radius:10px',
      'padding:10px 12px',
      'box-shadow:0 10px 30px rgba(0,0,0,0.45)',
      'white-space:pre-wrap',
      'word-break:break-word',
    ].join(';')
  );

  const header = document.createElement('div');
  header.setAttribute(
    'style',
    'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;color:#fca5a5;font-weight:700'
  );
  header.textContent = 'Quonnect debug (?debug=1)';

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Hide';
  close.setAttribute(
    'style',
    'background:transparent;border:1px solid rgba(255,255,255,0.25);color:#f9fafb;border-radius:6px;padding:2px 8px;font:inherit;cursor:pointer'
  );
  close.addEventListener('click', () => panel?.remove());
  header.appendChild(close);

  const body = document.createElement('div');
  body.setAttribute('data-debug-body', 'true');

  panel.appendChild(header);
  panel.appendChild(body);
  document.body.appendChild(panel);

  return { panel, body };
}

function renderErrors(): void {
  const overlay = ensureOverlay();
  if (!overlay) return;

  const context = [
    `URL: ${window.location.href}`,
    `UA: ${navigator.userAgent}`,
    `Time: ${new Date().toISOString()}`,
  ].join('\n');

  if (errors.length === 0) {
    overlay.body.textContent = `${context}\n\nNo errors captured yet.`;
    return;
  }

  overlay.body.textContent = [
    context,
    '',
    ...errors
      .slice(-8)
      .map(
        (entry, index) =>
          `#${index + 1} [${entry.kind}] ${entry.at}\n${entry.message}${
            entry.detail ? `\n${entry.detail}` : ''
          }`
      ),
  ].join('\n\n');
}

function record(kind: string, value: unknown): void {
  const entry: CapturedError = {
    kind,
    message: value instanceof Error ? value.message : String(value),
    detail: describe(value),
    at: new Date().toLocaleTimeString(),
  };
  errors.push(entry);
  if (errors.length > 20) errors.shift();

  // Keep the normal console trail for anyone using remote debugging too.
  if (kind === 'unhandledrejection') {
    console.error('[Quonnect] Unhandled promise rejection:', value);
  } else {
    console.error('[Quonnect] Uncaught error:', value);
  }

  renderErrors();
}

window.addEventListener('error', (event) => {
  record('error', event.error ?? event.message);
});

window.addEventListener('unhandledrejection', (event) => {
  record('unhandledrejection', event.reason);
});

if (debugEnabled) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderErrors, { once: true });
  } else {
    renderErrors();
  }
}

export {};
