/* S14 — Rhythm (Journey 8, R-25)

   The routine half of "Settled by day 90". Two things here are requirements
   rather than choices:

     - no per-slot "did you go?" is ever sent. Only a monthly "still going?",
       and only inside the weekly check-in.
     - a calendar write is its own explicit consent, per write. A slot existing
       does not imply it.

   PM 2026-12-08: one entry per activity or plan, never two. The saved-places
   section and the arrival-from-curation form therefore skip a place that is
   already in the week - its one entry is the slot card in the list, which
   carries the calendar label and the Edit and Delete buttons. The two
   explainer sections are gone with the buttons that needed them: the
   per-slot "Ally only writes to your calendar when you tap this" line, and
   the whole "Let Ally see when you're busy?" card. */

import { requireUser } from "@/lib/session";
import { busyBlocks, currentUser, rhythm, savedPicks, seesCalendarBusy } from "@/lib/store";
import { cityById } from "@/lib/cities";
import { feedbackAction } from "@/lib/actions";
import { busyAsWeekly } from "@/lib/rules";
import { calendarConfigured } from "@/lib/google-calendar";
import { AddSlot } from "./AddSlot";
import { AddAnything } from "./AddAnything";
import { SlotCard } from "./SlotCard";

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

  /* cityById, so a live-registered city (Kohima, Amini) is named too. */
  const cityName = cityById(currentUser().cityId ?? "")?.name ?? "";
  const slots = rhythm().sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  const saved = savedPicks();
  /* Only when the person has granted the freebusy read. Without it the
     clash check is Ally's own slots, and the add forms say what they can
     see (PM 2026-12-07: "provide user's calenday visibility into rythm else
     user might book at conflicting slot" - the grant UI that used to sit on
     this screen is gone, but the check itself runs on whatever grant the
     person has given, wherever they gave it). */
  const seesBusy = seesCalendarBusy();
  const busy = seesBusy ? busyAsWeekly(busyBlocks()) : [];

  /* One entry per activity (PM 2026-12-08). Matched on the PLACE, not the
     title: two places can share a name, and a title can be edited. */
  const inRhythm = (placeId: string) =>
    slots.some((s) => s.active !== false && !!s.placeId && s.placeId === placeId);

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          {/* PM 2026-12-13: "Rename Rythm to Rythm & Bookmark." The saved
              places section was always here; the title now says so. */}
          <h1 className="h1">Your rhythm &amp; bookmarks</h1>
          {/* PM 2026-12-13: "We should also display settle-in city as pin
              on top for which rythm and ookmark is shown because user can
              use Ally when he moves to different cities. So we should
              clearly indicate the settle-in city for why rythm or bookmark
              was set." A week of slots means nothing without the place it
              belongs to, and someone who moves again needs to see at a
              glance which city this week is for. */}
          {cityName && (
            <p className="meta" style={{ margin: "2px 0 0" }}>
              <span className="pill pill-neutral">📍 {cityName}</span>
            </p>
          )}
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
        /* PM 2026-12-08: "once it is added to Rhythm, the only buttons that
           can show is Edit or Delete" - and the calendar is a small gray
           label at the top of the card, "Add to Google Calendar" until the
           write happens and "Added to Google Calendar" with a tick after.
           SlotCard is the ONE entry per slot; nothing else on this screen
           repeats it. */
        slots.map((s) => (
          <SlotCard key={s.id} slot={s} existing={slots} busy={busy} configured={calendarConfigured()} />
        ))
      )}

      {/* Arrived from a pick card's "+ Add to rhythm" (PM 2026-12-07).
          The place is already chosen; what is missing is the day and the
          time, which is exactly what this screen can show against the rest
          of the week. Opened, not folded away, because the person pressed
          a button expecting to land on something.

          PM 2026-12-08: Cancel and "Add to Rhythm" as the two buttons, the
          default slot already selected. And if the place is already in
          the week, NOT rendered: its one entry is the slot card in the
          list above, and a second form would be the second entry the PM
          just forbade. */}
      {add && title && !inRhythm(add) && (
        <AddSlot placeId={add} title={title} existing={slots} busy={busy} startOpen />
      )}

      <AddAnything existing={slots} busy={busy} />

      {/* PM 2026-12-08, one entry per activity: a saved place that is
          already in the week is NOT offered again. The slot card in the
          list is its entry, with the calendar label and Edit and Delete on
          it; a second "make it regular" here would be the second entry. */}
      {saved.filter((pk) => !!pk.placeId && !inRhythm(pk.placeId)).length > 0 && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2">Make one of your saved places regular</strong>
          {saved.filter((pk) => !!pk.placeId && !inRhythm(pk.placeId)).map((pk) => (
            <div key={pk.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <AddSlot placeId={pk.placeId ?? ""} title={pk.name} existing={slots} busy={busy} />
              {/* PM 2026-12-13: "There should be option to delete bookmark
                  too." A bookmark could be made and never taken back from
                  this screen - the only way out was to find the card it
                  came from. Removing it here leaves the place itself
                  alone: it is still suggestible, just no longer kept. */}
              <form action={feedbackAction} style={{ display: "flex", justifyContent: "flex-end" }}>
                <input type="hidden" name="pickId" value={pk.id} />
                <input type="hidden" name="action" value="unsave" />
                <input type="hidden" name="back" value="/rhythm" />
                <button
                  type="submit"
                  className="btn2"
                  style={{ fontSize: 12, minHeight: 28, padding: "0 10px" }}
                  aria-label={`Remove the bookmark on ${pk.name}`}
                >
                  Remove bookmark
                </button>
              </form>
            </div>
          ))}
        </div>
      )}

      {/* PM 2026-12-13: "A section stating no bookmark yet should be
          displayed too if user had not bookmarked any recommendation."
          The screen says what an empty WEEK looks like; it said nothing
          at all about an empty set of bookmarks, so the half of the page
          named in its own title was simply missing. */}
      {saved.length === 0 && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong className="h2">No bookmarks yet</strong>
          <span className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Bookmark a suggestion with the 🔖 on its card and it will wait here —
            somewhere to keep the places you want to come back to, whether or not they
            become part of your week.
          </span>
        </div>
      )}

      {/* PM 2026-12-08, verbatim: "This is essentially information to the
          user about how Ally follows up on Rythm. It should be displayed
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
