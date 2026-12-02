/* S14 — Rhythm (Journey 8, R-25)

   The routine half of "Settled by day 90". Two things here are requirements
   rather than choices:

     - no per-slot "did you go?" is ever sent. Only a monthly "still going?",
       and only inside the weekly check-in.
     - a calendar write is its own explicit consent, per write. A slot existing
       does not imply it. */

import { requireUser } from "@/lib/session";
import { rhythm, rhythmProgress, savedPicks, weekdayName } from "@/lib/store";
import { Empty } from "@/components/States";
import { RhythmCharts } from "@/components/RhythmCharts";
import { connectCalendarAction, removeFromCalendarAction, removeSlotAction } from "@/lib/actions";
import { AddSlot } from "./AddSlot";
import { AddAnything } from "./AddAnything";

export default async function RhythmPage() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const slots = rhythm().sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  const saved = savedPicks();

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Your rhythm</h1>
          <p className="meta" style={{ margin: 0 }}>
            What your week looks like · {slots.length} {slots.length === 1 ? "slot" : "slots"}
          </p>
        </div>
      </div>

      {slots.length === 0 ? (
        <Empty
          title="Places you like can become regular ones"
          body="Like a place in For you to start. Ally will offer to make it a weekly slot, on a day and time you choose."
          action={{ label: "See what's for you", href: "/home" }}
        />
      ) : (
        slots.map((s) => (
          <div key={s.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <span>
                <strong className="h2" style={{ display: "block" }}>{s.title}</strong>
                <span className="meta">
                  {weekdayName(s.weekday)} {s.startTime} to {s.endTime}
                </span>
              </span>
              {s.calendarEventId ? (
                <span className="pill pill-safe">In your calendar</span>
              ) : (
                <span className="pill pill-neutral">Reminder only</span>
              )}
            </div>

            {s.companionUserId && (
              <span className="meta">With someone you met on Ally. Both of you agreed to this.</span>
            )}

            {/* ONE calendar control, never both at once (item 18): add when
                there is no event, remove when there is. The slot's own removal
                is a separate, differently-named thing. */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {s.calendarEventId ? (
                <form action={removeFromCalendarAction} style={{ flex: 1, minWidth: 180 }}>
                  <input type="hidden" name="slotId" value={s.id} />
                  <button type="submit" className="btn2" style={{ width: "100%" }}>
                    Remove from calendar
                  </button>
                </form>
              ) : (
                <form action={connectCalendarAction} style={{ flex: 1, minWidth: 180 }}>
                  <input type="hidden" name="slotId" value={s.id} />
                  <button type="submit" className="btn2" style={{ width: "100%" }}>
                    Add to Google Calendar
                  </button>
                </form>
              )}
              <form action={removeSlotAction} style={{ flex: 1, minWidth: 140 }}>
                <input type="hidden" name="slotId" value={s.id} />
                <button type="submit" className="btn2" style={{ width: "100%" }}>
                  Remove from rhythm
                </button>
              </form>
            </div>

            {!s.calendarEventId && (
              <span className="muted" style={{ fontSize: 12 }}>
                Ally only writes to your calendar when you tap this, each time. It reads nothing from
                it.
              </span>
            )}
          </div>
        ))
      )}

      {/* A rhythm is not only places: "Call mom" is a slot (item 18). */}
      <AddAnything />

      {saved.length > 0 && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2">Make one of your saved places regular</strong>
          {saved.map((pk) => (
            <AddSlot key={pk.id} placeId={pk.placeId ?? ""} title={pk.name} />
          ))}
        </div>
      )}

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13, lineHeight: 1.6 }}>
        <strong className="h2" style={{ fontSize: 15 }}>How Ally follows up</strong>
        <span className="muted">
          You get a reminder before each slot. Ally does <strong>not</strong> ask whether you went
          every week: once a place is in your rhythm it is yours. Once a month, inside your weekly
          check-in, it asks lightly whether you&apos;re still going.
        </span>
      </div>

      <RhythmCharts {...rhythmProgress()} />
    </div>
  );
}
