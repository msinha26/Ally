"use client";

/* A slot that is not a place (item 18).

   A rhythm is what you do every week, and not all of it is somewhere you go:
   "Call mom" on a Sunday evening is exactly the kind of thing that makes a
   week feel like yours. The store already allowed a slot with no place; there
   was simply no way to make one. */

import { useState } from "react";
import { addSlotAction } from "@/lib/actions";
import { SlotFields } from "./SlotFields";
import type { SlotWindow } from "@/lib/rules";

export function AddAnything({ existing, busy }: {
  existing: SlotWindow[];
  /** Calendar blocks, when the person has let Ally see them. */
  busy?: SlotWindow[];
}) {
  const [open, setOpen] = useState(false);
  /* PM 2026-12-07: "Text is bad. It cold be sophestocated as - add another
     to rythm or something similar." "Add anything to your rhythm" was
     written when this was the only way to add a slot that was not a place,
     so it had to announce that; now it is the main way in and reads like a
     disclaimer. It also cannot say "another" to someone with none. */
  /* PM 2026-12-20: "Add to your rythm" -> "Add to Rythm", which also
     matches the second label beside it and the "+ Add to rhythm" on a
     curation card. */
  const label = existing.length === 0 ? "Add to Rhythm" : "Add more to Rhythm";

  if (!open) {
    return (
      <button
        type="button"
        className="btn2"
        onClick={() => setOpen(true)}
        style={{ alignSelf: "flex-start", minHeight: 44 }}
      >
        {label}
      </button>
    );
  }

  return (
    <form action={addSlotAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row">
        <strong className="h2" style={{ fontSize: 15 }}>{label}</strong>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          style={{ border: "none", background: "none", fontSize: 18, minHeight: 44, minWidth: 44, cursor: "pointer", color: "var(--ink-muted)" }}
        >
          ×
        </button>
      </div>

      <label className="field">
        What is it?
        <input name="title" className="input" placeholder="Call mom" required />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          It does not have to be a place. A call, a walk, a class.
        </span>
      </label>

      <SlotFields existing={existing} busy={busy} weekday={0} startTime="19:00" endTime="19:30" />

      {/* PM 2026-12-07: "While adding to rythm - cancel and add". The only
          way out of this form was the × in its corner; the other add form
          on this screen has had Cancel beside Add all along, so the two
          disagreed about how to leave. */}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setOpen(false)}>
          Cancel
        </button>
        {/* PM 2026-12-08: same wording as the arrival-from-curation form,
            so the two ways in agree on what the submit does: it adds the
            slot to the rhythm, not to the calendar. */}
        <button type="submit" className="btn" style={{ flex: 1.4 }}>Add to Rhythm</button>
      </div>

      <span className="muted" style={{ fontSize: 12 }}>
        You get a reminder before it. Nothing is written to your calendar unless you ask, each time.
      </span>
    </form>
  );
}
