"use client";

/* The bookmark card's note: a pin icon next to the word "Note". Clicking
   it opens a textbox with a Save option; closed, the saved note (if any)
   shows as plain text. Saving posts the same feedbackAction the curation
   card's note used, so the note lands in the same place. PM 2026-12-24:
   after a successful save the textbox COLLAPSES and the saved note shows as
   plain text; the Note pin stays as the collapse/expand toggle. */

import { useActionState, useEffect, useState } from "react";
import { feedbackAction } from "@/lib/actions";
import { SavingNote } from "@/components/SavingNote";

export function BookmarkNote({
  pickId, note, back,
}: {
  pickId: string;
  note: string | null;
  back: string;
}) {
  const [open, setOpen] = useState(false);
  /* useActionState so the collapse happens only AFTER the server action
     returned - not optimistically, which would hide the box even when
     the save failed.

     PM 2026-12-27: the reducer used to return the constant "saved", and
     React bails out of a re-render when the next state is Object.is-equal
     to the current one. So the FIRST save collapsed the box and every save
     after it did not: the state was already "saved", nothing re-rendered,
     the effect below never ran again. A COUNT changes every time, so each
     save collapses. */
  const [saveCount, formAction] = useActionState(
    async (prev: number, formData: FormData) => {
      await feedbackAction(formData);
      return prev + 1;
    },
    0,
  );
  useEffect(() => {
    if (saveCount > 0) setOpen(false);
  }, [saveCount]);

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
        <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {/* PM 2026-12-27: "when Save is clicked nothing happens for a few
              seconds and the user thinks nothing is happening". The wait is
              real - the note is written and awaited before the response, so
              a lambda freeze cannot lose it - what was missing was saying
              so. Same card as every other wait in the app. */}
          <SavingNote heading="Please wait, your note is being updated." sub={null} />
          <input type="hidden" name="pickId" value={pickId} />
          <input type="hidden" name="action" value="note" />
          <input type="hidden" name="back" value={back} />
          {/* PM 2026-12-27: "if he presses Cancel his current unsaved update
              is discarded, while his previously saved note remains saved."
              The box is UNCONTROLLED and keyed on the saved note, so
              closing it unmounts the textarea and re-opening mounts a new
              one carrying whatever is stored now - an abandoned edit has
              nowhere to survive, and a save that changed the note brings
              the new text back rather than the text it replaced. */}
          <textarea
            key={note ?? ""}
            name="reason"
            className="input"
            rows={2}
            maxLength={280}
            defaultValue={note ?? ""}
            placeholder="Why did you save this?"
            autoFocus
            style={{ resize: "vertical", width: "100%" }}
          />
          <div style={{ display: "flex", gap: 8 }}>
            {/* Same look as the profile Edit/Save button: black with white
                text, slim-dark (PM 2026-12-24). */}
            <button type="submit" className="btn2 btn-slim-dark" style={{ fontSize: 12, minWidth: 100, padding: "0 12px" }}>
              Save
            </button>
            {/* PM 2026-12-26: Cancel is ALWAYS shown beside Save when the note
                box is open - "No, I don't want to write anything" collapses the
                box without saving. */}
            <button
              type="button"
              className="btn2"
              /* PM 2026-12-26: Cancel is the SAME vertical height as Save -
                 both are 44px now (the KYC button's height). */
              style={{ fontSize: 12, minWidth: 100, padding: "0 12px" }}
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
