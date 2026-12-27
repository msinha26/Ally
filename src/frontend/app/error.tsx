"use client";

import { useEffect, useState } from "react";

/* Global error boundary. Constitutional instruction 2026-12-16: a runtime
   error must be handled gracefully - never a raw 500 wall. Any uncaught error
   in a route renders this instead, with a retry that re-renders the segment.

   PM 2026-12-27: the layout is now the SAME 3-row card as the loading screen -
   row 1 the animated "ally" wordmark, row 2 "Something went wrong", row 3 the
   friendly line - plus row 4, the Try Again button. */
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
  /* PM 2026-12-27: "Try again" used to call reset() alone - when the same
     render error re-threw instantly the boundary re-rendered into the same
     screen and the tap appeared to do NOTHING. So: reset first; if this
     boundary is still mounted 1.5 s later (the error came straight back),
     fall back to a full reload, which always lands on a fresh render. */
  /* 2026-12-27, second pass: the first version read `retrying.current`
     inside a `useEffect(..., [])`. At mount the ref is false, so the effect
     returned before scheduling anything - and mutating a ref re-runs no
     effect and triggers no render, so the timeout was NEVER set and the
     button still did nothing. The retry is state now, so arming it actually
     re-runs the effect. */
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const t = setTimeout(() => window.location.reload(), 1500);
    return () => clearTimeout(t);
  }, [retrying]);
  /* 2026-12-27, THIRD pass, and the reason the first two did not hold:
     reset() re-renders the segment, and when it throws again React MOUNTS
     A NEW BOUNDARY. A fresh instance starts with retrying=false and the
     timeout above is cleared by the old instance's unmount, so the
     fallback reload never ran - "Try again does nothing", reported three
     times.

     The intent has to outlive the component, so it is written where a
     remount can still see it. One reload only: if the page comes back
     and still errors, reloading again would be a loop, and the person is
     better served by the screen standing still. */
  useEffect(() => {
    let armed = false;
    try { armed = sessionStorage.getItem("ally-retry-armed") === "1"; } catch { /* private mode */ }
    if (!armed) return;
    try { sessionStorage.removeItem("ally-retry-armed"); } catch { /* ignore */ }
    const t = setTimeout(() => window.location.reload(), 1200);
    return () => clearTimeout(t);
  }, []);
  return (
    <span className="working-overlay working-overlay-interactive" role="alert">
      <span className="working-card">
        <span className="ally-loader-logo ally-loader-logo-sm" role="img" aria-label="Ally">
          <span aria-hidden="true">a</span>
          <span className="ally-loader-bar" style={{ height: 28, background: "#e8557f" }} />
          <span
            className="ally-loader-bar ally-loader-bar-2"
            style={{ height: 24, background: "#e59a00" }}
          />
          <span aria-hidden="true">y</span>
        </span>
        <strong className="ally-loader-h">Something went wrong</strong>
        <span className="ally-loader-p">
          {staleAction
            ? "Ally was just updated - this page is reloading itself so everything matches. Nothing you did was lost."
            : "Ally hit an unexpected error while drawing this screen. Nothing you did was lost - your answers, likes and bookmarks are already saved."}
        </span>
        {/* PM 2026-12-27: raw internal error text (e.g. "PickCard: reason must
            not be empty (PRD 8.1)") must never reach this screen - the message
            is still used for the stale-action detection above, never shown. */}
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (staleAction) {
              /* 2026-12-27: these two touches were bare. sessionStorage
                 THROWS on access when a browser blocks site data (private
                 mode, strict settings), and this is the error screen -
                 the one place that must not be able to fail. A throw here
                 took the whole button out, which is one more way "Try
                 again" could do nothing. */
              let reloadedOnce = false;
              try {
                reloadedOnce = sessionStorage.getItem("ally-reloaded-for-action") === "1";
              } catch { /* storage blocked: treat as not yet reloaded */ }
              if (!reloadedOnce) {
                try { sessionStorage.setItem("ally-reloaded-for-action", "1"); } catch { /* ignore */ }
                window.location.reload();
                return;
              }
            }
            try { sessionStorage.setItem("ally-retry-armed", "1"); } catch { /* private mode */ }
            setRetrying(true);
            reset();
          }}
        >
          {staleAction ? "Reload Ally" : "Try again"}
        </button>
      </span>
    </span>
  );
}
