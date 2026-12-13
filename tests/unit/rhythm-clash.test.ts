/* A clash is a warning, never a wall.
 *
 * PM 2026-12-07: "on the rhythm screen, the user can select, okay, this item
 * on this date, and the system should validate, saying that, okay, you
 * already have some item added in your calendar. Maybe you need to, at this
 * time, maybe you need to add this item to some other slot."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { minutesOfDay, slotsOverlap, slotClashes, freeSlotsNear } from "../../src/frontend/lib/rules.ts";

const at = (weekday: number, startTime: string, endTime: string, extra = {}) =>
  ({ weekday, startTime, endTime, ...extra });

describe("minutesOfDay", () => {
  test("reads a time, and refuses anything that is not one", () => {
    assert.equal(minutesOfDay("07:30"), 450);
    assert.equal(minutesOfDay("00:00"), 0);
    for (const bad of ["24:00", "07:60", "7.30", "", "evening", "19"]) {
      assert.equal(minutesOfDay(bad), null, bad);
    }
  });
});

describe("slotsOverlap", () => {
  test("a different day never clashes", () => {
    assert.equal(slotsOverlap(at(5, "18:00", "19:00"), at(6, "18:00", "19:00")), false);
  });

  test("back-to-back is NOT a clash", () => {
    /* Half-open: a class ending at 18:00 and a walk starting at 18:00 is
       a week that works, not a conflict to warn about. */
    assert.equal(slotsOverlap(at(5, "17:00", "18:00"), at(5, "18:00", "19:00")), false);
  });

  test("a genuine overlap is one, in either order", () => {
    assert.equal(slotsOverlap(at(5, "17:00", "19:00"), at(5, "18:00", "20:00")), true);
    assert.equal(slotsOverlap(at(5, "18:00", "20:00"), at(5, "17:00", "19:00")), true);
  });

  test("one slot wholly inside another clashes", () => {
    assert.equal(slotsOverlap(at(5, "17:00", "21:00"), at(5, "18:00", "19:00")), true);
  });

  test("a window that ends before it starts clashes with nothing", () => {
    /* Rather than with everything, which is what a naive comparison does. */
    assert.equal(slotsOverlap(at(5, "19:00", "18:00"), at(5, "18:30", "19:30")), false);
  });
});

describe("slotClashes", () => {
  const existing = [
    at(5, "18:00", "19:00", { id: "a", title: "Yoga", active: true }),
    at(5, "07:00", "08:00", { id: "b", title: "Walk", active: true }),
    at(5, "18:30", "19:30", { id: "c", title: "Old", active: false }),
  ];

  test("THE PM'S CASE: a new Friday evening slot finds the one already there", () => {
    const got = slotClashes(at(5, "18:30", "19:30"), existing);
    assert.deepEqual(got.map((g) => g.title), ["Yoga"]);
  });

  test("an inactive slot is not a clash - it is not in their week", () => {
    assert.ok(!slotClashes(at(5, "18:30", "19:30"), existing).some((g) => g.title === "Old"));
  });

  test("editing a slot does not report the slot being edited", () => {
    const got = slotClashes(at(5, "18:00", "19:00", { id: "a" }), existing);
    assert.deepEqual(got.map((g) => g.id), []);
  });

  test("a free evening reports nothing", () => {
    assert.deepEqual(slotClashes(at(5, "20:00", "21:00"), existing), []);
  });
});

describe("freeSlotsNear", () => {
  const existing = [at(5, "18:00", "19:00", { id: "a", active: true })];

  test("offers one window before and one after, the same length", () => {
    const got = freeSlotsNear(at(5, "18:30", "19:30"), existing);
    assert.equal(got.length, 2);
    for (const g of got) {
      assert.equal(minutesOfDay(g.endTime)! - minutesOfDay(g.startTime)!, 60);
      assert.deepEqual(slotClashes({ weekday: 5, ...g }, existing), [], `${g.startTime} must be free`);
    }
    assert.ok(minutesOfDay(got[0].startTime)! < minutesOfDay("18:30")!);
    assert.ok(minutesOfDay(got[1].startTime)! > minutesOfDay("18:30")!);
  });

  test("it suggests nothing outside waking hours", () => {
    for (const g of freeSlotsNear(at(5, "06:30", "07:30"), existing)) {
      assert.ok(minutesOfDay(g.startTime)! >= minutesOfDay("06:00")!);
      assert.ok(minutesOfDay(g.endTime)! <= minutesOfDay("23:00")!);
    }
  });

  test("a full day offers nothing rather than something false", () => {
    const packed = [at(5, "06:00", "23:00", { id: "x", active: true })];
    assert.deepEqual(freeSlotsNear(at(5, "10:00", "11:00"), packed), []);
  });
});

/* The two ways in, and where the calendar read stops.
 *
 * PM 2026-12-07: "there are two ways to add to the rhythm. Whatever the user
 * suggested, the system suggested in the curation, user can say, okay, I want
 * to add it to my ... rhythm. And the user can also go directly to the rhythm
 * and add an item."
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...p: string[]) => readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const TRUST = F("components", "Trust.tsx");
const FIELDS = F("app", "(app)", "rhythm", "SlotFields.tsx");
const PAGE = F("app", "(app)", "rhythm", "page.tsx");
const GCAL = F("lib", "google-calendar.ts");

describe("adding to rhythm from curation", () => {
  test("the pick card offers it", () => {
    assert.match(TRUST, /\+ Add to rhythm/);
    assert.match(TRUST, /\/rhythm\?add=\$\{encodeURIComponent\(placeId\)\}/);
  });

  test("it is NOT behind a like - the PM said 'or maybe if he does not even like'", () => {
    /* The control gained an inRhythm prop on 2026-12-13, so that an item
       already added reports rather than invites. What this test defends
       is unchanged: it is offered on the PLACE alone, never gated on a
       like. */
    assert.match(TRUST, /\{placeId && <AddToRhythm placeId=\{placeId\} name=\{name\}/);
    assert.ok(!/liked && <AddToRhythm/.test(TRUST), "a like must not gate it");
    assert.ok(!/saved && <AddToRhythm/.test(TRUST), "nor a bookmark");
  });

  test("a like and a rhythm slot stay separate signals", () => {
    assert.match(TRUST, /A like feeds taste; a rhythm slot is a\s*\* commitment/);
  });

  test("arriving from a card opens the editor already filled in", () => {
    assert.match(PAGE, /add && title/);
    assert.match(PAGE, /startOpen/);
  });
});

describe("both forms validate, and neither reads Google", () => {
  test("one shared field set, so a clash cannot be caught in only one place", () => {
    for (const f of ["AddSlot.tsx", "AddAnything.tsx"]) {
      assert.match(F("app", "(app)", "rhythm", f), /<SlotFields/, f);
    }
  });

  test("a clash warns and never blocks", () => {
    assert.match(FIELDS, /You can still add it here/);
    assert.ok(!/disabled=\{clashes/.test(FIELDS), "the submit must never be disabled by a clash");
  });

  test("it offers the free windows the PM asked for", () => {
    assert.match(FIELDS, /freeSlotsNear/);
    assert.match(FIELDS, /or take one of these instead/);
  });

  /* This test used to assert that Ally read NOTHING from the calendar,
     to stop a read arriving by accident while PRD 10.3 still said so. The
     PM has since decided otherwise, explicitly - "provide user's calenday
     visibility into rythm else user might book at conflicting slot" - so
     the gate now guards the ENVELOPE of that read instead of forbidding
     it. Each line below is a limit that must not quietly widen. */

  test("the read is FREEBUSY, never calendar.readonly", () => {
    /* freebusy can return only start and end. It cannot return a title, a
       guest or a location - enforced by Google, so no bug of ours can
       widen it. calendar.readonly would hand Ally the contents of every
       meeting to answer "is Friday 7pm free?". */
    /* Comments stripped: the header explains WHY it is not readonly, and
       matching that prose is not a test. */
    /* Block comments only, and line comments that START a line: a
       bare //.* also eats the "//" inside an https:// URL. */
    const code = GCAL.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.match(code, /auth\/calendar\.freebusy/);
    assert.ok(!/calendar\.readonly/.test(code), "readonly is too much for a clash check");
  });

  test("nothing stores a title, because nothing can receive one", () => {
    const TYPES = F("lib", "types.ts");
    const block = /export interface BusyBlock \{[\s\S]*?\}/.exec(TYPES)?.[0] ?? "";
    assert.ok(block.length > 0, "BusyBlock must exist");
    for (const field of ["title", "summary", "description", "location", "attendee"]) {
      assert.ok(!new RegExp(field, "i").test(block), `BusyBlock must not carry ${field}`);
    }
    assert.match(block, /start: string/);
    assert.match(block, /end: string/);
  });

  test("it is a THIRD grant: granting one never grants another", () => {
    const STORE = F("lib", "store.ts");
    assert.match(STORE, /kind: "write" \| "busy"/);
    /* Revoking the read must leave the write alone, and vice versa. */
    assert.match(STORE, /export function revokeBusyGrant/);
    assert.match(STORE, /g\.userId === userId && g\.kind === "busy"/);
  });

  test("the screen works without the grant, and says what it can see", () => {
    const PAGE2 = F("app", "(app)", "rhythm", "page.tsx");
    assert.match(PAGE2, /seesCalendarBusy\(\)/);
    assert.match(PAGE2, /seesBusy \? busyAsWeekly\(busyBlocks\(\)\) : \[\]/,
      "no grant means no busy windows, not a broken screen");
  });

  test("a calendar clash is raised softly; only Ally's own slots are stated as fact", () => {
    /* A block folded onto a weekday was true of ONE week. Saying "you
       already have something every Friday" would overclaim. */
    assert.match(FIELDS, /notice notice-info/);
    assert.match(FIELDS, /a one-off is not every week/);
    assert.match(FIELDS, /It\s*\n?\s*cannot see what it was/);
  });
});
