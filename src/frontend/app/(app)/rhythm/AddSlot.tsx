"use client";

import { useState } from "react";
import { addSlotAction, removeSlotAction, updateSlotAction } from "@/lib/actions";
import { SlotFields } from "./SlotFields";
import { weekdayNameOf } from "@/lib/when";
import type { SlotWindow } from "@/lib/rules";

/** A slot is created only on the person's yes, with the day and time they
    choose. Ally never sets one on its own (R-25).
 *
 *  PM 2026-12-07: "When already added, edit and delete button only." A
 *  place already in the week kept offering "Make it regular", which would
 *  have added a second slot for the same place. When it is already there
 *  the only honest choices are to move it or to drop it.
 */
export function AddSlot({
  placeId, title, existing, busy, startOpen = false,
}: {
  placeId: string;
  title: string;
  existing: SlotWindow[];
  /** Calendar blocks, when the person has let Ally see them. */
  busy?: SlotWindow[];
  /** Opened already, when the person arrived here by pressing
      "+ Add to rhythm" on a pick card. */
  startOpen?: boolean;
}) {
  /* Already in the week? Matched on the PLACE, not the title: two places
     can share a name, and a title can be edited. */
  const mine = existing.find(
    (e) => e.active !== false && !!e.placeId && e.placeId === placeId,
  );

  const [open, setOpen] = useState(startOpen);
  const [editing, setEditing] = useState(false);

  /* ---- already there: say when, then edit or delete ------------------ */
  if (mine && !editing) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <div className="row" style={{ alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14 }}>{title}</strong>
          <span className="meta">
            {weekdayNameOf(mine.weekday)} {mine.startTime}–{mine.endTime}
          </span>
          <span className="pill pill-safe" style={{ marginLeft: "auto" }}>In your rhythm</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn2 btn-slim-dark" style={{ flex: 1 }} onClick={() => setEditing(true)}>
            Edit
          </button>
          <form action={removeSlotAction} style={{ flex: 1 }}>
            <input type="hidden" name="slotId" value={mine.id ?? ""} />
            <button type="submit" className="btn2" style={{ width: "100%" }}>Delete</button>
          </form>
        </div>
      </div>
    );
  }

  /* ---- already there, and being moved -------------------------------- */
  if (mine && editing) {
    return (
      <form
        action={updateSlotAction}
        onSubmit={() => setEditing(false)}
        style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--border)", paddingTop: 10 }}
      >
        <input type="hidden" name="slotId" value={mine.id ?? ""} />
        <strong style={{ fontSize: 14 }}>{title}</strong>
        {/* Its own id goes in, so it never reports clashing with itself. */}
        <SlotFields
          existing={existing}
          busy={busy}
          slotId={mine.id}
          weekday={mine.weekday}
          startTime={mine.startTime}
          endTime={mine.endTime}
        />
        <div style={{ display: "flex", gap: 8 }}>
          {/* PM 2026-12-26: Cancel is BLACK, Save is WHITE (the settings pairing). */}
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setEditing(false)}>Cancel</button>
          <button type="submit" className="btn2" style={{ flex: 1.4 }}>Save</button>
        </div>
      </form>
    );
  }

  /* ---- not there yet -------------------------------------------------- */
  if (!open) {
    return (
      <button type="button" className="btn2" onClick={() => setOpen(true)} style={{ justifyContent: "space-between" }}>
        <span>{title}</span>
        <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>Make it regular</span>
      </button>
    );
  }

  return (
    <form action={addSlotAction} style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
      <input type="hidden" name="placeId" value={placeId} />
      <input type="hidden" name="title" value={title} />
      <strong style={{ fontSize: 14, fontFamily: "var(--font-head)" }}>{title}</strong>

      <SlotFields existing={existing} busy={busy} />

      <div style={{ display: "flex", gap: 8 }}>
        {/* PM 2026-12-26: Cancel is the BLACK button, the white one is the
            submit ("Add") - same black-left/white-right pairing as Settings. */}
        <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setOpen(false)}>Cancel</button>
        {/* PM 2026-12-08: "it should mention Cancel and Add to Rhythm as
            the button" - the landing from the curation card opens with a
            default slot already selected, so the submit says what it does:
            this adds the place to the rhythm, not to the calendar. */}
        <button type="submit" className="btn2" style={{ flex: 1.4 }}>Add</button>
      </div>
    </form>
  );
}
