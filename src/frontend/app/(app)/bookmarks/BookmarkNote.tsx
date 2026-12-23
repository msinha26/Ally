"use client";

/* The bookmark card's note: a pin icon next to the word "Note". Clicking
   it opens a textbox with a Save option; closed, the saved note (if any)
   shows as plain text. Saving posts the same feedbackAction the curation
   card's note used, so the note lands in the same place. */

import { useState } from "react";
import { feedbackAction } from "@/lib/actions";

export function BookmarkNote({
  pickId, note, back,
}: {
  pickId: string;
  note: string | null;
  back: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? "Hide the note" : "Note"}
        style={{
          display: "inline-flex", alignItems: "center", gap: 6, alignSelf: "flex-start",
          font: "inherit", fontSize: 13, color: "var(--ink-muted)",
          background: "none", border: "none", padding: 0, cursor: "pointer",
        }}
      >
        Note
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 17v5" />
          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
        </svg>
      </button>
      {!open && note && (
        <span className="muted" style={{ fontSize: 12.5 }}>{note}</span>
      )}
      {open && (
        <form action={feedbackAction} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <input type="hidden" name="pickId" value={pickId} />
          <input type="hidden" name="action" value="note" />
          <input type="hidden" name="back" value={back} />
          <textarea
            name="reason"
            className="input"
            rows={2}
            maxLength={280}
            defaultValue={note ?? ""}
            placeholder="Why did you save this?"
            autoFocus
            style={{ resize: "vertical", width: "100%" }}
          />
          <div>
            <button type="submit" className="btn2" style={{ fontSize: 12, minHeight: 30, padding: "0 12px" }}>
              Save
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
