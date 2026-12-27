"use client";

/* One slot, one entry (PM 2026-12-08: "any activity or any plan has to be
   shown in only one entry. There cannot be two different entries for the
   same activity or the plan.").

   The card carries exactly three things, in the order the PM set out:

   - At the top, a small gray label for the calendar. Two states, and only
     two: "Add to Google Calendar" when the slot has not been written, and
     "Added to Google Calendar" with a tick when it has. The label IS the
     calendar control now - the old button row is gone, because a slot that
     is in the rhythm has no choices left except Edit and Delete.
   - The title, the day and the time.
   - Edit and Delete. Nothing else. Not "Remove from calendar": after an
     edit the label resets to "Add to Google Calendar" on its own (the
     store clears the link), and the person manages the old event inside
   Google Calendar itself - Ally does not delete what it can no longer
   vouch for matching the slot.

   The Google round trip already returns here: the tap goes to the OAuth
   start with the slot in the state, and the callback writes one event and
   lands back on /rhythm?calendar=connected (PM 2026-12-08: "the user should
   ideally be redirected back to this screen after the calendar has been
   saved"). */

import { useState } from "react";
import { connectCalendarAction, removeSlotAction, updateSlotAction } from "@/lib/actions";
import { SlotFields } from "./SlotFields";
import { weekdayNameOf } from "@/lib/when";
import type { RhythmSlot } from "@/lib/types";
import type { SlotWindow } from "@/lib/rules";

export function SlotCard({ slot, existing, busy, configured }: {
  slot: RhythmSlot;
  /** Every slot already in the week, for the clash check while editing. */
  existing: SlotWindow[];
  /** Calendar blocks, when the person has let Ally see them. */
  busy?: SlotWindow[];
  /** Whether the Google OAuth pair is present. Without it there is no
      Google to write to, and the label offers the .ics download instead -
      still a real add, never a claimed one. */
  configured: boolean;
}) {
  const [editing, setEditing] = useState(false);

  /* ---- being moved ---------------------------------------------------- */
  if (editing) {
    return (
      <form
        action={updateSlotAction}
        onSubmit={() => setEditing(false)}
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <input type="hidden" name="slotId" value={slot.id} />
        <strong className="h2" style={{ fontSize: 15 }}>{slot.title}</strong>
        {/* Its own id goes in, so it never reports clashing with itself. */}
        <SlotFields
          existing={existing}
          busy={busy}
          slotId={slot.id}
          weekday={slot.weekday}
          startTime={slot.startTime}
          endTime={slot.endTime}
        />
        <div style={{ display: "flex", gap: 8 }}>
          {/* PM 2026-12-26: Cancel is BLACK, Save is WHITE (the settings pairing). */}
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setEditing(false)}>Cancel</button>
          <button type="submit" className="btn2" style={{ flex: 1.4 }}>Save</button>
        </div>
      </form>
    );
  }

  /* ---- the one entry -------------------------------------------------- */
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span>
          <strong className="h2" style={{ display: "block" }}>{slot.title}</strong>
          <span className="meta">
            {weekdayNameOf(slot.weekday)} {slot.startTime} to {slot.endTime}
          </span>
        </span>

        {/* The small gray label, at the top, next to the title. */}
        {slot.calendarEventId ? (
          <span className="pill pill-safe" style={{ whiteSpace: "nowrap" }}>
            ✓ Added to Google Calendar
          </span>
        ) : configured ? (
          /* A write is its own explicit consent, per write (R-25). The tap
             is the ask, Google's consent screen is the yes, and the
             callback lands back on this screen. */
          <form action={connectCalendarAction}>
            <input type="hidden" name="slotId" value={slot.id} />
            <button type="submit" className="pill pill-neutral" style={{ whiteSpace: "nowrap", cursor: "pointer" }}>
              Add to Google Calendar
            </button>
          </form>
        ) : (
          /* No OAuth pair: a real .ics download, not a claimed add. A plain
             link, not a form action - a server-action redirect is followed
             as an internal navigation and the browser never downloads. */
          <a
            href={`/api/rhythm/ics?slot=${slot.id}`}
            download="ally-rhythm.ics"
            className="pill pill-neutral"
            style={{ whiteSpace: "nowrap" }}
          >
            Add to your calendar
          </a>
        )}
      </div>

      {slot.companionUserId && (
        <span className="meta">With someone you met on Ally. Both of you agreed to this.</span>
      )}

      {/* "Once it is added to Rhythm, the only buttons that can show is
          Edit or Delete" (PM 2026-12-08). */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn2 btn-slim-dark" style={{ flex: 1, minWidth: 120 }} onClick={() => setEditing(true)}>
          Edit
        </button>
        <form action={removeSlotAction} style={{ flex: 1, minWidth: 120 }}>
          <input type="hidden" name="slotId" value={slot.id} />
          <button type="submit" className="btn2" style={{ width: "100%" }}>Delete</button>
        </form>
      </div>
    </div>
  );
}
