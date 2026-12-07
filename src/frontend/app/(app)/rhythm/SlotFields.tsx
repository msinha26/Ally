"use client";

/* The day and time of a slot, and what else is already there.
 *
 * PM 2026-12-07: "on the rhythm screen, the user can select, okay, this
 * item on this date, and the system should validate, saying that, okay,
 * you already have some item added in your calendar. Maybe you need to, at
 * this time, maybe you need to add this item to some other slot."
 *
 * Shared by both ways in - a liked place and "add anything" - because the
 * two forms had the same three fields written out twice, and a validation
 * that only one of them performed would be worse than none.
 *
 * A clash WARNS, it never blocks. It is the person's week, and two things
 * at once is sometimes exactly what they mean. Ally says what it can see
 * and leaves the choice alone (R-25: Ally never sets a slot on its own,
 * and by the same reasoning never refuses one).
 *
 * What it can see is Ally's OWN slots. The PM also asked for the Google
 * calendar to be read; that is a separate decision, because PRD 10.3 and
 * rhythm-and-calendar.md 3.1 say Ally "Reads: Nothing" from it. Everything
 * here runs on the grant the person has already given, which is none.
 */

import { useState } from "react";
import { slotClashes, freeSlotsNear, type SlotWindow } from "@/lib/rules";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function SlotFields({
  existing, busy = [], weekday: initialWeekday = 5, startTime: initialStart = "16:00", endTime: initialEnd = "18:00", slotId,
}: {
  /** Every slot already in this person's week, for the clash check. */
  existing: SlotWindow[];
  /** Blocks from the person's Google calendar, folded onto weekdays, and
      only when they have let Ally see them. Start and end only - the
      freebusy scope returns no title, so there is none to show. */
  busy?: SlotWindow[];
  weekday?: number;
  startTime?: string;
  endTime?: string;
  /** Set when editing, so a slot does not clash with itself. */
  slotId?: string;
}) {
  const [weekday, setWeekday] = useState(initialWeekday);
  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);

  const candidate: SlotWindow = { id: slotId, weekday, startTime, endTime };
  const clashes = slotClashes(candidate, existing);
  /* Kept apart from Ally's own slots on purpose. A weekly slot clashing is
     a FACT about every week; a calendar block clashing is true of the week
     it was in, folded onto that weekday - so it is raised as something to
     look at, never stated as a certainty. */
  const busyClashes = slotClashes(candidate, busy);
  /* A free window must miss BOTH, or the suggestion walks into the other. */
  const alternatives = clashes.length > 0 || busyClashes.length > 0
    ? freeSlotsNear(candidate, [...existing, ...busy])
    : [];

  return (
    <>
      <label className="field">
        Which day?
        <select
          name="weekday"
          className="select"
          value={weekday}
          onChange={(e) => setWeekday(Number(e.target.value))}
        >
          {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </select>
      </label>

      <div style={{ display: "flex", gap: 8 }}>
        <label className="field" style={{ flex: 1 }}>
          From
          <input
            name="startTime" type="time" className="input"
            value={startTime} onChange={(e) => setStartTime(e.target.value)}
          />
        </label>
        <label className="field" style={{ flex: 1 }}>
          To
          <input
            name="endTime" type="time" className="input"
            value={endTime} onChange={(e) => setEndTime(e.target.value)}
          />
        </label>
      </div>

      {clashes.length === 0 && busyClashes.length > 0 && (
        <div className="notice notice-info" role="status">
          <strong>Your calendar has something around then.</strong>
          <span style={{ display: "block", marginTop: 4, fontSize: 13, lineHeight: 1.55 }}>
            Ally can see that {DAYS[weekday]} {startTime}–{endTime} was busy in a recent week. It
            cannot see what it was, and a one-off is not every week — add it anyway if you know
            it is free.
          </span>
          {alternatives.length > 0 && (
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              {alternatives.map((a) => (
                <button
                  key={a.startTime}
                  type="button"
                  className="btn2"
                  style={{ minHeight: 36, fontSize: 13 }}
                  onClick={() => { setStartTime(a.startTime); setEndTime(a.endTime); }}
                >
                  {a.startTime}–{a.endTime}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {clashes.length > 0 && (
        <div className="notice notice-warn" role="status">
          <strong>
            {DAYS[weekday]} {startTime}–{endTime} already has{" "}
            {clashes.map((c) => c.title).filter(Boolean).join(" and ") || "something else"}.
          </strong>
          <span style={{ display: "block", marginTop: 4, fontSize: 13, lineHeight: 1.55 }}>
            {alternatives.length > 0
              ? "You can still add it here — or take one of these instead:"
              : "You can still add it here. There is no free window of this length left that day."}
          </span>
          {alternatives.length > 0 && (
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              {alternatives.map((a) => (
                <button
                  key={a.startTime}
                  type="button"
                  className="btn2"
                  style={{ minHeight: 36, fontSize: 13 }}
                  onClick={() => { setStartTime(a.startTime); setEndTime(a.endTime); }}
                >
                  {a.startTime}–{a.endTime}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
