/* "Add to calendar in Rhythm MUST add the rythm to calendar" (PM 2026-12-08,
 * verbatim: "Fix the BUG --> Add to calendar in Rythm MUST add the rythm to
 * calendar.").
 *
 * The bug was the keyless half of the build: without the Google OAuth pair
 * there is no Google to write to, and the button's stub branch recorded a
 * placeholder id that made the screen SAY "In your calendar" while nothing
 * had been added to any calendar. The tap now produces a real .ics file
 * (lib/google-calendar.ts slotIcs, served by /api/rhythm/ics): the exact
 * 3.2 event, openable by any calendar as a real recurring event.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { slotIcs, firstOccurrence } from "../../src/frontend/lib/google-calendar.ts";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const ACTIONS = F("lib", "actions.ts");
const ROUTE = F("app", "api", "rhythm", "ics", "route.ts");
/* PM 2026-12-08: the calendar control is a small gray label on the slot
   card (SlotCard.tsx), not a button row on the page. */
const CARD = F("app", "(app)", "rhythm", "SlotCard.tsx");

const SLOT = { id: "rs-1", title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" };
/* Wednesday 2026-12-02 20:00 UTC: the next Friday 16:00 IST is
   2026-12-04 16:00 IST. */
const NOW = new Date("2026-12-02T20:00:00Z");

describe("the .ics the keyless build downloads", () => {
  test("is the 3.2 event: the next matching weekday in IST, weekly, reminder at 60", () => {
    const ics = slotIcs(SLOT, NOW);
    assert.match(ics, /BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /VERSION:2\.0\r\n/);
    assert.match(ics, /UID:ally-rhythm-rs-1@ally\r\n/);
    assert.match(ics, /DTSTART;TZID=Asia\/Kolkata:20261204T160000\r\n/);
    assert.match(ics, /DTEND;TZID=Asia\/Kolkata:20261204T180000\r\n/);
    assert.match(ics, /RRULE:FREQ=WEEKLY\r\n/);
    assert.match(ics, /TRIGGER:-PT60M\r\n/);
    assert.match(ics, /SUMMARY:Café X\r\n/);
    /* CRLF line endings, the RFC's own. */
    assert.ok(!/(?<!\r)\n/.test(ics), "every line break must be CRLF");
  });

  test("the start agrees with the Google write path, because both come from firstOccurrence", () => {
    const ics = slotIcs(SLOT, NOW);
    const at = firstOccurrence(SLOT, NOW);
    /* firstOccurrence is the 16:00 IST instant = 10:30 UTC. */
    assert.equal(at, "2026-12-04T10:30:00.000Z");
    assert.match(ics, /DTSTART;TZID=Asia\/Kolkata:20261204T160000/);
  });

  test("a title with iCalendar syntax in it is escaped, so the file still parses", () => {
    const tricky = { ...SLOT, title: "Cafe, X; Friday\r\nwalk" };
    const ics = slotIcs(tricky, NOW);
    assert.match(ics, /SUMMARY:Cafe\\, X\\; Friday\\nwalk\r\n/);
    assert.ok(!/SUMMARY:Cafe, X/.test(ics), "a bare comma would end the property early");
  });
});

describe("the tap adds the rhythm, and never claims an add that did not happen", () => {
  test("the keyless branch downloads the file; the placeholder id branch is gone", () => {
    assert.match(ACTIONS, /redirect\(`\/api\/rhythm\/ics\?slot=\$\{encodeURIComponent\(slotId\)\}`\)/);
    assert.ok(
      !/store\.connectCalendar\(slotId\);\s*\n\s*revalidatePath\("\/rhythm"\);/.test(ACTIONS),
      "the stub must not record a placeholder event id that says In your calendar while nothing was added",
    );
    /* The Google path is unchanged: the tap is still the ask, and Google's
       consent screen is still the yes. */
    assert.match(ACTIONS, /redirect\(`\/api\/auth\/google\/calendar\/start\?slot=/);
  });

  test("the download route is session-gated and only serves the person's own slot", () => {
    assert.match(ROUTE, /sessionAccount\(await sessionToken\(\)\)/);
    assert.match(ROUTE, /!account \|\| !account\.confirmedAt/);
    assert.match(ROUTE, /s\.id === slotId && s\.userId === account\.userId/);
    assert.match(ROUTE, /Content-Type": "text\/calendar; charset=utf-8"/);
    /* A header is not a place for user-typed text. */
    assert.match(ROUTE, /filename="ally-rhythm\.ics"/);
    assert.match(ROUTE, /Cache-Control": "no-store"/);
  });

  test("the label says what it can do - and the keyless control is a LINK, not a form action", () => {
    /* PM 2026-12-08, verbatim: "nothing halledned when add to calendar was
       pressed." The first cut of this fix made the keyless control a form
       whose server action redirect()ed to the .ics route - but Next.js
       follows a server-action redirect as an internal navigation, so the
       browser never performed the download and the tap did nothing. A
       plain <a> is a real top-level GET: the browser fetches the file and
       saves it. This pin keeps the control a link so that cannot return. */
    assert.match(
      CARD,
      /href=\{`\/api\/rhythm\/ics\?slot=\$\{slot\.id\}`\}/,
      "the keyless control must link straight to the .ics route",
    );
    assert.match(CARD, /download="ally-rhythm\.ics"/);
    assert.match(CARD, />\s*Add to your calendar\s*<\/a>/);
    /* The Google half is unchanged: the form and the consent flow stay. */
    assert.match(CARD, /<form action=\{connectCalendarAction\}/);
    assert.match(CARD, />\s*Add to Google Calendar\s*<\/button>/);
  });
});
