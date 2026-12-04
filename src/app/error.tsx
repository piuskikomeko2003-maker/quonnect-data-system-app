'use client';

import { useEffect } from 'react';

/**
 * Route-level error boundary. Keeps the user on a retry screen when a page
 * component throws during render, instead of leaving the last spinner on screen.
 */
export default function ErrorBoundary({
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
    console.error('[Quonnect] Route error boundary:', error);
  }, [error]);

  return (
    <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center">
      <div className="bg-white border border-border rounded-xl max-w-md w-full p-8 shadow-modal">
        <div className="w-14 h-14 bg-red/10 border border-red/20 rounded-full flex items-center justify-center mx-auto mb-4 text-red">
          <span className="text-xl font-bold">!</span>
        </div>
        <h2 className="text-sm font-bold text-text-primary mb-1">Something went wrong</h2>
        <p className="text-xs text-text-secondary leading-relaxed mb-5">
          The page could not finish loading. Check your connection and retry.
        </p>

        {debug && (
          <pre className="text-left max-h-[220px] overflow-auto bg-[#0f172a] text-[#f8fafc] rounded-lg p-3 text-[10px] leading-relaxed whitespace-pre-wrap break-words mb-5">
            {error?.message || 'Unknown error'}
            {error?.stack ? `\n\n${error.stack}` : ''}
            {error?.digest ? `\n\nDigest: ${error.digest}` : ''}
          </pre>
        )}

        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex items-center justify-center rounded-md bg-accent px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
