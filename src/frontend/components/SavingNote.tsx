"use client";

import { useFormStatus } from "react-dom";

/** PM 2026-12-27: while a summary Save is in flight, the SAME 3-row card
 *  the curation wait uses - row 1 the animated "ally" wordmark, row 2
 *  "Please wait, your updates are getting saved...", row 3 a muted subline -
 *  so the person is never left staring at a silent button. Rendered INSIDE
 *  the <form> so useFormStatus sees the pending action. */
export function SavingNote({
  heading = "Please wait, your updates are getting saved…",
  sub = "Hang on - this takes a few seconds.",
}: {
  heading?: string;
  /** PM 2026-12-27: null for a two-row card - the Ask wait says everything
   *  it needs to in the heading, and an invented subline below it would be
   *  filler. The three-row callers are unchanged. */
  sub?: string | null;
} = {}) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  return (
    <span className="working-overlay" role="status" aria-live="polite">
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
        <strong className="ally-loader-h">{heading}</strong>
        {sub ? <span className="ally-loader-p">{sub}</span> : null}
      </span>
    </span>
  );
}
