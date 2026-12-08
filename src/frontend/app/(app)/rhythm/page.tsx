/* S14 — Rhythm (Journey 8, R-25)

   The routine half of "Settled by day 90". Two things here are requirements
   rather than choices:

     - no per-slot "did you go?" is ever sent. Only a monthly "still going?",
       and only inside the weekly check-in.
     - a calendar write is its own explicit consent, per write. A slot existing
       does not imply it. */

import { requireUser } from "@/lib/session";
import { busyBlocks, rhythm, savedPicks, seesCalendarBusy, weekdayName } from "@/lib/store";
import { busyAsWeekly } from "@/lib/rules";
import {
  connectCalendarAction, removeFromCalendarAction, removeSlotAction, stopSeeingBusyAction,
} from "@/lib/actions";
import { calendarConfigured } from "@/lib/google-calendar";
import { AddSlot } from "./AddSlot";
import { AddAnything } from "./AddAnything";

export default async function RhythmPage({
  searchParams,
}: {
  searchParams: Promise<{ calendar?: string; add?: string; title?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { calendar, add, title } = await searchParams;

  const slots = rhythm().sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  const saved = savedPicks();
  /* Only when the person has granted the freebusy read. Without it the
     clash check is Ally's own slots, and the card below says so. */
  const seesBusy = seesCalendarBusy();
  const busy = seesBusy ? busyAsWeekly(busyBlocks()) : [];

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Your rhythm</h1>
          <p className="meta" style={{ margin: 0 }}>
            {slots.length === 0
              ? "Nothing in your week yet"
              : `What your week looks like · ${slots.length} ${slots.length === 1 ? "slot" : "slots"}`}
          </p>
        </div>
      </div>

      {/* The calendar round trip answers here, in plain words. The failed
          state is the degraded rule in person-readable form: the slot is
          untouched and the reminders still work (rhythm-and-calendar.md 3.4). */}
      {calendar === "connected" && (
        <div role="status" className="notice notice-info">
          It&apos;s in your calendar, with a reminder an hour before.
        </div>
      )}
      {calendar === "failed" && (
        <div role="alert" className="notice notice-warn">
          Ally couldn&apos;t reach Google Calendar this time. Your slot is saved and your reminders
          still work — try the calendar again any time.
        </div>
      )}

      {slots.length === 0 ? (
        /* PM 2026-12-07: "Remove the button. Improve he heading since not
           only places but also activities to do can we part of rythm."

           The heading said "Places you like can become regular ones",
           which was true before "Add anything to your rhythm" existed and
           is half the story now - a call home on a Sunday is a slot too,
           and it never involves a place.

           The button is gone because it sent people AWAY from the screen
           they had just opened, to find a place to like, when the thing
           they wanted is right below: "Add anything to your rhythm" sits
           a few lines down and needs no place at all. */
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2" style={{ fontSize: 15 }}>No rhythm yet</strong>
          <span className="muted" style={{ fontSize: 13.5, lineHeight: 1.6 }}>
            A rhythm is the handful of things you do every week — a café on Friday evenings, a
            class, a walk, a call home. It does not have to be a place.
          </span>
          <span className="muted" style={{ fontSize: 13.5, lineHeight: 1.6 }}>
            Add one below and Ally will remind you before it, and can put it in your calendar if
            you ask. It will not check up on you: once something is in your rhythm it is yours,
            and once a month the weekly check-in asks lightly whether you are still going.
          </span>
        </div>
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

            {/* One state, one set of controls (items 18, 40).

                Not in the calendar: the only thing on offer is putting it
                there. In the calendar: take it out of the calendar, or out of
                the rhythm altogether. "Add to calendar" and "Remove from
                rhythm" never sit side by side. */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {s.calendarEventId ? (
                <>
                  <form action={removeFromCalendarAction} style={{ flex: 1, minWidth: 180 }}>
                    <input type="hidden" name="slotId" value={s.id} />
                    <button type="submit" className="btn2" style={{ width: "100%" }}>
                      Remove from calendar
                    </button>
                  </form>
                  <form action={removeSlotAction} style={{ flex: 1, minWidth: 160 }}>
                    <input type="hidden" name="slotId" value={s.id} />
                    <button type="submit" className="btn2" style={{ width: "100%" }}>
                      Remove from rhythm
                    </button>
                  </form>
                </>
              ) : calendarConfigured() ? (
                <form action={connectCalendarAction} style={{ flex: 1, minWidth: 180 }}>
                  <input type="hidden" name="slotId" value={s.id} />
                  <button type="submit" className="btn2" style={{ width: "100%" }}>
                    Add to Google Calendar
                  </button>
                </form>
              ) : (
                /* PM 2026-12-08, verbatim: "nothing halledned when add to
                   calendar was pressed". The keyless control used to be a
                   form whose action redirect()ed to the .ics route - but
                   Next.js follows a server-action redirect as an internal
                   navigation, so the browser never performed the download
                   and the tap did nothing. A plain link is a real top-level
                   GET: the browser fetches the file and saves it. */
                <a
                  href={`/api/rhythm/ics?slot=${s.id}`}
                  download="ally-rhythm.ics"
                  className="btn2"
                  style={{ flex: 1, minWidth: 180, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}
                >
                  Add to your calendar
                </a>
              )}
            </div>

            {!s.calendarEventId && (
              <span className="muted" style={{ fontSize: 12 }}>
                {calendarConfigured()
                  ? "Ally only writes to your calendar when you tap this, each time. It reads nothing from it."
                  : "This downloads the slot as a calendar file. Open it and the weekly slot, with its reminder an hour before, is added to your calendar."}
              </span>
            )}
          </div>
        ))
      )}

      {/* A rhythm is not only places: "Call mom" is a slot (item 18). */}
      {/* Letting Ally see when you are busy (PM 2026-12-07: "provide
          user's calenday visibility into rythm else user might book at
          conflicting slot").

          Its own consent, asked here and nowhere else - never at sign-in,
          never folded into "Add to Google Calendar". The screen works
          without it and says so, which is the point of asking rather
          than assuming. */}
      {calendarConfigured() && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {seesBusy ? (
            <>
              <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                <strong className="h2" style={{ fontSize: 15 }}>Ally can see when you&apos;re busy</strong>
                <span className="pill pill-safe" style={{ marginLeft: "auto" }}>On</span>
              </div>
              <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                It sees only the start and end of blocks in your calendar for the next four weeks —
                never what they are, who is in them or where. It uses them to warn you before you
                put a slot on top of one.
              </span>
              <form action={stopSeeingBusyAction}>
                <button type="submit" className="btn2" style={{ minHeight: 38, fontSize: 13 }}>
                  Stop reading my calendar
                </button>
              </form>
            </>
          ) : (
            <>
              <strong className="h2" style={{ fontSize: 15 }}>Let Ally see when you&apos;re busy?</strong>
              <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                Right now a clash is only checked against the slots below, so Ally cannot tell you
                that a Friday evening is already taken by something in your own calendar. If you
                let it look, it sees only the start and end of blocks — never what they are, who
                is in them or where. Separate from adding slots TO your calendar, and you can stop
                it any time.
              </span>
              <a href="/api/auth/google/calendar/start?read=1" className="btn2" style={{ minHeight: 38, fontSize: 13, alignSelf: "flex-start" }}>
                Let Ally see when I&apos;m busy
              </a>
            </>
          )}
        </div>
      )}

      {/* Arrived from a pick card's "+ Add to rhythm" (PM 2026-12-07).
          The place is already chosen; what is missing is the day and the
          time, which is exactly what this screen can show against the rest
          of the week. Opened, not folded away, because the person pressed
          a button expecting to land on something. */}
      {add && title && (
        <AddSlot placeId={add} title={title} existing={slots} busy={busy} startOpen />
      )}

      <AddAnything existing={slots} busy={busy} />

      {saved.length > 0 && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2">Make one of your saved places regular</strong>
          {saved.map((pk) => (
            <AddSlot key={pk.id} placeId={pk.placeId ?? ""} title={pk.name} existing={slots} busy={busy} />
          ))}
        </div>
      )}

      {/* PM 2026-12-08, verbatim: "This is essentially information to the
          user about how Ally follows up on RythM. It should be displayed
          even when there is no Rythm added to screen." This RETIRES the
          earlier 2026-12-07 rule that the empty screen must not explain
          reminders and calendar writes for slots that do not exist: the
          card is shown always, empty week or not. */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13, lineHeight: 1.6 }}>
        <strong className="h2" style={{ fontSize: 15 }}>How Ally follows up</strong>
        <span className="muted">
          You get a reminder before each slot. Ally does <strong>not</strong> ask whether you went
          every week: once a place is in your rhythm it is yours. Once a month, inside your weekly
          check-in, it asks lightly whether you&apos;re still going.
        </span>
      </div>

      {/* PM 2026-12-07: "Remove your progress sections from rythm. they
          will be added in reports." They were already on /reports, the
          same two components with the same data, so this screen was the
          second copy rather than the only one - nothing is lost. Rhythm
          is now what your week IS; reports is how it has gone. */}
    </div>
  );
}
