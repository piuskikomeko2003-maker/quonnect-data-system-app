'use client';

import { useEffect } from 'react';

/**
 * Root-level error boundary. Next.js renders this instead of the app when a
 * top-level render/hydration error occurs, so users get a clear retry screen
 * instead of a frozen spinner.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const debug =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debug') === '1';

  useEffect(() => {
    console.error('[Quonnect] Global error boundary:', error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8fafc',
          color: '#0f172a',
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          padding: 24,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 460,
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            padding: 28,
            textAlign: 'center',
            boxShadow: '0 12px 36px rgba(15,23,42,0.08)',
          }}
        >
          <h1 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: 13, lineHeight: 1.6, color: '#475569', margin: '0 0 18px' }}>
            The page could not finish loading. Check your connection and retry.
          </p>

          {debug && (
            <pre
              style={{
                textAlign: 'left',
                maxHeight: 220,
                overflow: 'auto',
                background: '#0f172a',
                color: '#f8fafc',
                borderRadius: 8,
                padding: 12,
                fontSize: 10,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                margin: '0 0 18px',
              }}
            >
              {error?.message || 'Unknown error'}
              {error?.digest ? `\nDigest: ${error.digest}` : ''}
            </pre>
          )}

          <button
            type="button"
            onClick={() => reset()}
            style={{
              background: '#0284c7',
              color: '#ffffff',
              border: 'none',
              borderRadius: 8,
              padding: '10px 18px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      </body>
    </html>
  );
}
