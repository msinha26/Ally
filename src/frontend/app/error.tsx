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
  /* PM 2026-12-24: "Server Action <id> was not found on the server" means
     the open tab's client bundle is older than the deployed server (action
     IDs change every build) - seen after a deploy when a landmark entry
     submitted from a stale tab. A plain reset replays the same stale ID, so
     this case reloads the page once, which pulls the matching bundle. */
  const staleAction = /was not found on the server|Failed to find Server Action/i.test(error?.message ?? "");
  return (
    <div className="wrap mid" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 80 }}>
      <h1 className="h1" style={{ fontSize: 24 }}>Something went wrong</h1>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
        {staleAction
          ? "Ally was just updated - this page is reloading itself so everything matches. Nothing you did was lost."
          : "Ally hit an unexpected error while drawing this screen. Nothing you did was lost - your answers, likes and bookmarks are already saved. Try again."}
      </p>
      {error?.message && !staleAction && (
        <span className="muted" style={{ fontSize: 12 }}>
          {error.message}
        </span>
      )}
      <div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (staleAction) {
              if (!sessionStorage.getItem("ally-reloaded-for-action")) {
                sessionStorage.setItem("ally-reloaded-for-action", "1");
                window.location.reload();
                return;
              }
            }
            reset();
          }}
        >
          {staleAction ? "Reload Ally" : "Try again"}
        </button>
      </div>
    </div>
  );
}
