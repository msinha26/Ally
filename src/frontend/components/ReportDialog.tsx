"use client";

/* PM 2026-12-16: "Report something to Ally" opens a POPUP, not another
   screen. The dialog carries the reason, a free-text box, and screenshot
   proof - at most 2 images, each at most 5 MB (rules.REPORT_MAX_SHOTS /
   REPORT_MAX_SHOT_BYTES; the server action re-validates). The client checks
   the same limits on file pick so the person is told immediately, and the
   input is cleared when a pick breaks them. */

import { useState } from "react";
import { reportAction } from "@/lib/actions";
import { REPORT_MAX_SHOTS, REPORT_MAX_SHOT_BYTES } from "@/lib/rules";

const REASONS = [
  { id: "harassment", label: "Harassment" },
  { id: "fake_profile", label: "Fake profile" },
  { id: "broker_unlabelled", label: "A broker who isn't labelled" },
  { id: "unsafe_behaviour", label: "Unsafe behaviour" },
  { id: "spam", label: "Spam" },
  { id: "other", label: "Something else" },
];

function mb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

export function ReportDialog({
  subjectId, threadId, label = "Report",
}: {
  subjectId: string;
  threadId?: string | null;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [shotError, setShotError] = useState<string | null>(null);
  const [shotNames, setShotNames] = useState<string[]>([]);

  function pickShots(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    setShotError(null);
    if (files.length > REPORT_MAX_SHOTS) {
      setShotError(`At most ${REPORT_MAX_SHOTS} screenshots.`);
      setShotNames([]);
      e.target.value = "";
      return;
    }
    const tooBig = files.find((f) => f.size > REPORT_MAX_SHOT_BYTES);
    const notImage = files.find((f) => !f.type.startsWith("image/"));
    if (tooBig) {
      setShotError(`Each screenshot must be at most ${mb(REPORT_MAX_SHOT_BYTES)} — ${tooBig.name} is ${mb(tooBig.size)}.`);
      setShotNames([]);
      e.target.value = "";
      return;
    }
    if (notImage) {
      setShotError("Screenshots must be images.");
      setShotNames([]);
      e.target.value = "";
      return;
    }
    setShotNames(files.map((f) => f.name));
  }

  return (
    <>
      <button
        type="button"
        className="btn2"
        style={{ flex: 1, minWidth: 96, fontSize: 14 }}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report to Ally"
          style={{
            position: "fixed", inset: 0, zIndex: 60, display: "flex",
            alignItems: "center", justifyContent: "center", padding: 16,
            background: "rgba(20, 16, 12, 0.45)",
          }}
          onClick={() => setOpen(false)}
        >
          <form
            action={reportAction}
            encType="multipart/form-data"
            className="card"
            style={{
              display: "flex", flexDirection: "column", gap: 14, width: "100%",
              maxWidth: 520, maxHeight: "86vh", overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <input type="hidden" name="subjectId" value={subjectId} />
            <input type="hidden" name="threadId" value={threadId ?? ""} />

            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2">Report to Ally</strong>
              <button
                type="button"
                className="chip"
                style={{ minHeight: 32, fontSize: 12 }}
                onClick={() => setOpen(false)}
                aria-label="Close the report popup"
              >
                ✕
              </button>
            </div>

            <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>What happened?</legend>
              {REASONS.map((r, i) => (
                <label key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, minHeight: 36 }}>
                  <input
                    type="radio"
                    name="reason"
                    value={r.id}
                    defaultChecked={i === 0}
                    style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }}
                  />
                  {r.label}
                </label>
              ))}
            </fieldset>

            <label className="field">
              Anything else we should know?
              <textarea name="details" className="textarea" placeholder="Optional" />
            </label>

            <label className="field">
              Screenshot proof, optional: up to {REPORT_MAX_SHOTS} images, each at most {mb(REPORT_MAX_SHOT_BYTES)}
              <input
                type="file"
                name="screenshots"
                accept="image/*"
                multiple
                onChange={pickShots}
                style={{ display: "block", width: "100%", marginTop: 4, fontSize: 13 }}
              />
              {shotNames.length > 0 && (
                <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
                  Attached: {shotNames.join(", ")}
                </span>
              )}
              {shotError && (
                <span role="alert" style={{ display: "block", fontSize: 12, color: "var(--danger)" }}>
                  {shotError}
                </span>
              )}
            </label>

            {threadId && (
              <label
                style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, padding: 12, borderRadius: 12, background: "var(--accent-soft)" }}
              >
                <input
                  type="checkbox"
                  name="conversationShared"
                  style={{ width: 20, height: 20, marginTop: 2, accentColor: "var(--accent-deep)" }}
                />
                <span>
                  <strong>Share this conversation with the moderator</strong>
                  <span style={{ display: "block", marginTop: 4, fontSize: 13 }} className="muted">
                    Without this, no one at Ally can read it.
                  </span>
                </span>
              </label>
            )}

            <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
              <input type="checkbox" name="blockToo" defaultChecked style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
              Block them too
            </label>

            <button type="submit" className="btn">Send the report</button>

            <span className="muted" style={{ fontSize: 12 }}>
              A blocked person is never told. A moderator decides within 6 hours.
            </span>
          </form>
        </div>
      )}
    </>
  );
}
