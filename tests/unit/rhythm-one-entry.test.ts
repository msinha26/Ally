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

  test("the add forms say Cancel (black) and Add (white)", () => {
    /* PM 2026-12-08: landing from the curation card opens the form with a
       default slot selected and exactly two buttons. PM 2026-12-26: Cancel
       is the black .btn, the submit is the white .btn2 labelled "Add". */
    assert.match(ADDSLOT, />\s*Add\s*<\/button>/);
    assert.match(ADDSLOT, /className="btn"[\s\S]*?>Cancel<\/button>/);
    assert.match(ADDSLOT, /type="submit" className="btn2"[^>]*>Add</);
    assert.match(ADDSLOT, /startOpen/);
    assert.match(ADDANYTHING, />\s*Add\s*<\/button>/);
    assert.match(ADDANYTHING, /className="btn"[\s\S]*?>\s*Cancel\s*<\/button>/);
    assert.match(ADDANYTHING, /type="submit" className="btn2"[^>]*>Add</);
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

describe("PM 2026-12-26: Edit is always visible beside Delete on a rhythm slot", () => {
  test("btn-slim-dark has a global fallback so it is never white-on-white", () => {
    const CSS = F("app", "globals.css");
    const block = CSS.slice(CSS.indexOf(".btn-slim-dark,"));
    assert.match(block, /background: var\(--st-ink, var\(--accent\)\);/);
    assert.match(block, /border: 1px solid var\(--st-ink, var\(--accent\)\);/);
    assert.ok(!/background: var\(--st-ink\);/.test(block.slice(0, block.indexOf("}"))));
  });
  test("SlotCard renders Edit and Delete together in the one entry", () => {
    assert.match(CARD, /btn-slim-dark[\s\S]*?>\s*Edit\s*<\/button>/);
    assert.match(CARD, /removeSlotAction[\s\S]*?>\s*Delete\s*<\/button>/);
  });
});

describe("PM 2026-12-26: after adding, the Add-more panel collapses to its button", () => {
  test("AddAnything wraps addSlotAction and closes the form after the add", () => {
    const A = F("app", "(app)", "rhythm", "AddAnything.tsx");
    assert.match(A, /const submit = async \(fd: FormData\) => \{\s*await addSlotAction\(fd\);\s*setOpen\(false\);\s*\};/);
    assert.match(A, /<form action=\{submit\}/);
  });
});

describe("PM 2026-12-26: editing a rhythm slot saves AND persists", () => {
  test("updateSlot mirrors the edited slot to the database", () => {
    const STORE = F("lib", "store.ts");
    const block = STORE.slice(STORE.indexOf("export function updateSlot("));
    assert.match(block, /persist\.mirror\(\(\) => persist\.persistRhythmSlot\(slot\)\);/);
  });
  test("both edit forms collapse on Save (the tap visibly does something)", () => {
    const CARD = F("app", "(app)", "rhythm", "SlotCard.tsx");
    const ADD = F("app", "(app)", "rhythm", "AddSlot.tsx");
    assert.equal((CARD.match(/action=\{updateSlotAction\}[\s\S]*?onSubmit=\{\(\) => setEditing\(false\)\}/g) ?? []).length, 1);
    assert.match(ADD, /action=\{updateSlotAction\}[\s\S]*?onSubmit=\{\(\) => setEditing\(false\)\}/);
  });
});

describe("PM 2026-12-26: the yellow clash-warning section is gone from all rhythm forms", () => {
  test("SlotFields renders no notice-warn / 'already has' block", () => {
    const FIELDS = F("app", "(app)", "rhythm", "SlotFields.tsx");
    assert.ok(!/notice-warn/.test(FIELDS), "no yellow notice in the shared fields");
    assert.ok(!/already has/.test(FIELDS), "no clash text in the shared fields");
  });
});

describe("PM 2026-12-26: Add / Add more buttons are the KYC button's 44px height", () => {
  test("the collapsed Add button and the AddSlot row button are 44px", () => {
    const A = F("app", "(app)", "rhythm", "AddAnything.tsx");
    assert.match(A, /className="btn2"[\s\S]*?minHeight: 44/);
    const S = F("app", "(app)", "rhythm", "AddSlot.tsx");
    assert.match(S, /<button type="button" className="btn2"/);
    const CSS = F("app", "globals.css");
    assert.match(CSS, /\.btn2 \{\s*min-height: 44px;/);
    assert.match(CSS, /\.btn \{[\s\S]*?min-height: 44px;/);
    assert.match(CSS, /\.btn-slim-dark,[\s\S]*?height: 44px;/);
    assert.match(CSS, /\.st-btn \{\s*width: 100%;\s*height: 44px;/);
  });
});

describe("PM 2026-12-26: edit-form Cancel is black and Save is white, both at the Why-KYC 44px height", () => {
  test("rhythm edit forms: Cancel=btn (black), Save=btn2 (white)", () => {
    for (const f of ["SlotCard.tsx", "AddSlot.tsx"]) {
      const C = F("app", "(app)", "rhythm", f);
      assert.match(C, /className="btn" style=\{\{ flex: 1 \}\} onClick=\{\(\) => setEditing\(false\)\}>Cancel</);
      assert.match(C, /type="submit" className="btn2" style=\{\{ flex: 1\.4 \}\}>Save</);
      assert.ok(!/className="btn btn-slim-dark"[^>]*>Save</.test(C), "Save is no longer black in the edit form");
    }
    const CSS = F("app", "globals.css");
    /* Why KYC trigger + Start KYC are .st-btn = 44px; .btn/.btn2/btn-slim-dark all 44px now */
    assert.match(CSS, /\.st-btn \{\s*width: 100%;\s*height: 44px;/);
    assert.match(CSS, /\.btn \{[\s\S]*?min-height: 44px;/);
    assert.match(CSS, /\.btn2 \{\s*min-height: 44px;/);
    assert.match(CSS, /\.btn-slim-dark,[\s\S]*?height: 44px;/);
  });
});
