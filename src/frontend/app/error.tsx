"use client";

/* Global error boundary. Constitutional instruction 2026-12-16: a runtime
   error must be handled gracefully - never a raw 500 wall. Any uncaught error
   in a route renders this instead, with a retry that re-renders the segment. */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="wrap mid" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 80 }}>
      <h1 className="h1" style={{ fontSize: 24 }}>Something went wrong</h1>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
        Ally hit an unexpected error while drawing this screen. Nothing you did was lost - your
        answers, likes and bookmarks are already saved. Try again.
      </p>
      {error?.message && (
        <span className="muted" style={{ fontSize: 12 }}>
          {error.message}
        </span>
      )}
      <div>
        <button type="button" className="btn" onClick={reset}>
          Try again
        </button>
      </div>
    </div>
  );
}
