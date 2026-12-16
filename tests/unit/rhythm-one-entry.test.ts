/* PM 2026-12-08, one entry per activity: "within the Rhythm screen, any
 * activity or any plan has to be shown in only one entry. There cannot be
 * two different entries for the same activity or the plan."
 *
 * What that means on the screen:
 *
 * - A slot appears ONCE, as the slot card in the list. The saved-places
 *   section and the arrival-from-curation form skip a place that is already
 *   in the week, so no second form for the same place can appear.
 * - The card carries the small gray calendar label (Add to Google Calendar
 *   / Added to Google Calendar with a tick) and only Edit and Delete.
 * - The two explainer sections are gone with the buttons that needed them:
 *   the per-slot "Ally only writes to your calendar when you tap this"
 *   line, and the whole "Let Ally see when you're busy?" card.
 * - An edit that moves the slot resets the calendar link, so the label
 *   honestly returns to "Add to Google Calendar" for the new time.
 */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { resetStore, addSlot } from "../../src/frontend/lib/store.ts";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
/* Comments stripped before matching: the header of page.tsx explains WHY the
   sections were removed, and matching that prose is not a test (the same
   convention as rhythm-clash.test.ts). */
const CODE = (...p: string[]) =>
  F(...p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const PAGE = CODE("app", "(app)", "rhythm", "page.tsx");
const CARD = CODE("app", "(app)", "rhythm", "SlotCard.tsx");
const ADDSLOT = F("app", "(app)", "rhythm", "AddSlot.tsx");
const ADDANYTHING = F("app", "(app)", "rhythm", "AddAnything.tsx");

beforeEach(() => {
  resetStore();
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

describe("one entry per activity (PM 2026-12-08)", () => {
  test("a place already in the week is not offered twice", () => {
    /* The one-entry gate, used by BOTH the arrival-from-curation form and
       the saved-places section. */
    assert.match(PAGE, /const inRhythm = \(placeId: string\)/);
    assert.match(PAGE, /add && title && !inRhythm\(add\)/,
      "arriving from a card must not open a second entry for a place already in the week");
    /* the saved-places -> rhythm offer moved to the bookmarks tab; the
       arrival-from-curation form keeps the one-entry gate */
    assert.ok(!/!inRhythm\(pk\.placeId\)/.test(PAGE));
    /* No slot is rendered outside the list: the card is the only entry. */
    assert.match(PAGE, /<SlotCard key=\{s\.id\}/);
  });

  test("the slot card carries the calendar label and only Edit and Delete", () => {
    /* Two states, and only two: the gray "Add to Google Calendar" label,
       and the ticked "Added to Google Calendar". */
    assert.match(CARD, /✓ Added to Google Calendar/);
    assert.match(CARD, /Add to Google Calendar/);
    assert.ok(!/Remove from calendar/.test(CARD), "the card offers only Edit and Delete");
    assert.match(CARD, />\s*Edit\s*<\/button>/);
    assert.match(CARD, />\s*Delete\s*<\/button>/);
    /* The gray label sits at the top, in the row with the title - not in
       a button row at the bottom. */
    assert.match(CARD, /pill pill-neutral/);
  });

  test("the two explainer sections are gone", () => {
    assert.ok(!/Let Ally see when you/.test(PAGE), "the busy-visibility card is removed from the screen");
    assert.ok(!/only writes to your calendar when you tap this/.test(PAGE),
      "the per-slot write-consent line is removed");
    assert.ok(!/This downloads the slot as a calendar file/.test(PAGE),
      "the per-slot keyless explanation is removed");
    assert.ok(!/Remove from calendar/.test(PAGE));
  });

  test("the add forms say Cancel and Add to Rhythm", () => {
    /* PM 2026-12-08: landing from the curation card opens the form with a
       default slot selected and exactly two buttons. */
    assert.match(ADDSLOT, />\s*Add to Rhythm\s*<\/button>/);
    assert.match(ADDSLOT, /startOpen/);
    assert.match(ADDANYTHING, />\s*Add to Rhythm\s*<\/button>/);
  });
});

describe("an edit resets the calendar label, honestly (PM 2026-12-08)", () => {
  test("moving a slot that was in Google Calendar clears the link", () => {
    /* "if previous slot was already added to calendar, user change the
       slot here and still the status will show Added to Google Calendar,
       whereas the previous slot was added, not this one. So we should
       reset it." */
    const slot = addSlot({ placeId: null, title: "Mukti hair & beauty salon", weekday: 5, startTime: "16:00", endTime: "19:00" });
    store.connectCalendar(slot.id, "real-gcal-id");
    const moved = store.updateSlot(slot.id, { weekday: 6, startTime: "10:00", endTime: "13:00" });
    assert.ok(moved);
    const after = store.rhythm().find((s) => s.id === slot.id)!;
    assert.equal(after.calendarEventId, null, "the new time was never added, so the label must reset");
    assert.equal(after.calendarConsentAt, null);
  });

  test("a save with nothing changed keeps the link", () => {
    /* A no-op save must not cost the person their calendar: only a real
       move resets the label. */
    const slot = addSlot({ placeId: null, title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" });
    store.connectCalendar(slot.id, "real-gcal-id");
    store.updateSlot(slot.id, { weekday: 5, startTime: "16:00", endTime: "18:00" });
    const after = store.rhythm().find((s) => s.id === slot.id)!;
    assert.equal(after.calendarEventId, "real-gcal-id");
  });
});
