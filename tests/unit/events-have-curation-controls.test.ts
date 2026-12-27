/* PM 2026-12-28: "add 1) Source 2) + Add to rhythm 3) Bookmark 4) Like and
   Dislike to events items too, just like the way they are displayed for
   essential and non essential curation items."

   "Just like" is the point: an event is rendered by the SAME PickCard the
   other two rails use, so the four controls are not reimplemented and
   cannot drift. PickCard already knew how to show an event - `startsAt`
   makes it print the date where a place prints its distance.

   The hard part is identity. All four controls key off an id, and an event
   has no place id - only a title, a date and a booking link. Its POSITION
   cannot serve: the rail is re-searched on every visit and returns in a
   different order, so a positional id would hand tomorrow's card the like
   somebody left on today's.

   Run: node --test --experimental-strip-types tests/unit/events-have-curation-controls.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { eventKey } from "../../src/frontend/lib/store.ts";

const HOME = readFileSync(
  new URL("../../src/frontend/app/(app)/home/page.tsx", import.meta.url), "utf8");
const TRUST = readFileSync(
  new URL("../../src/frontend/components/Trust.tsx", import.meta.url), "utf8");

const ev = (over: Partial<{ title: string; startsAt: string; bookingUrl: string }> = {}) => ({
  title: "Garba night at Town Hall",
  startsAt: "2026-12-30T18:30:00+05:30",
  bookingUrl: "https://example.org/garba",
  ...over,
});

describe("an event's id is its content, never its position", () => {
  test("the same event is the same id every time", () => {
    assert.equal(eventKey(ev()), eventKey(ev()));
  });

  test("ORDER CANNOT CHANGE IT - this is the whole point", () => {
    /* The rail re-ranks on every visit (rankEvents). If the id moved with
       the row, a like would follow the POSITION and land on a different
       event entirely. */
    const rail = [ev(), ev({ title: "Street food walk", bookingUrl: "https://example.org/food" })];
    const before = rail.map(eventKey);
    const after = [...rail].reverse().map(eventKey);
    assert.deepEqual([...after].reverse(), before, "reordering the rail must not renumber anything");
  });

  test("two different events never collide", () => {
    assert.notEqual(eventKey(ev()), eventKey(ev({ bookingUrl: "https://example.org/other" })));
    assert.notEqual(eventKey(ev()), eventKey(ev({ title: "Something else" })));
    assert.notEqual(eventKey(ev()), eventKey(ev({ startsAt: "2026-12-31T18:30:00+05:30" })));
  });

  test("the same title on two different dates is two events", () => {
    /* A weekly night out is not one thing to like once. */
    assert.notEqual(
      eventKey(ev({ startsAt: "2026-12-30T18:30:00+05:30", bookingUrl: "" })),
      eventKey(ev({ startsAt: "2027-01-06T18:30:00+05:30", bookingUrl: "" })));
  });

  test("it is a plain, storable string", () => {
    assert.match(eventKey(ev()), /^ev-[0-9a-z]+$/, "goes into a URL and a ledger row");
  });
});

describe("the four controls, from the same component the other rails use", () => {
  test("the events rail renders a PickCard, not its own markup", () => {
    assert.match(HOME, /events\.map\(\(e\) => \{/);
    assert.match(HOME, /<PickCard\s*\n\s*key=\{key\}/);
    assert.ok(!/Opens the organiser&apos;s page/.test(HOME),
      "the hand-rolled event anchor is gone - that is what had no controls");
  });

  test("the id is passed as BOTH pickId and placeId", () => {
    /* pickId is what Bookmark and the thumbs key off; placeId is what
       "+ Add to rhythm" needs, and what the feedback ledger matches on
       when a rail has been rebuilt. */
    assert.match(HOME, /pickId=\{key\}/);
    assert.match(HOME, /placeId=\{key\}/);
    assert.match(HOME, /const key = eventKey\(e\);/);
  });

  test("its current state is read, so a like SHOWS when you come back", () => {
    assert.match(HOME, /saved=\{isSavedPick\(key\)\}/);
    assert.match(HOME, /liked=\{isLiked\(key\)\}/);
    assert.match(HOME, /disliked=\{isDisliked\(key\)\}/);
    assert.match(HOME, /inRhythm=\{isInRhythm\(key\)\}/);
  });

  test("PickCard gates only rhythm on placeId - Source, Bookmark and thumbs need just the pick", () => {
    assert.match(TRUST, /\{placeId && <AddToRhythm placeId=\{placeId\} name=\{name\} inRhythm=\{Boolean\(inRhythm\)\} \/>\}/);
    assert.match(TRUST, /<SourceLink source=\{source\} \/>/);
    assert.match(TRUST, /<BookmarkButton pickId=\{pickId\} saved=\{Boolean\(saved\)\} back=\{back\} \/>/);
    assert.match(TRUST, /<FeedbackButtons pickId=\{pickId\}/);
  });
});

describe("Ally still copies no listing (PRD 6.4)", () => {
  test("the card links to the organiser's own page, in a new tab", () => {
    assert.match(HOME, /href=\{e\.bookingUrl\}/);
    assert.match(HOME, /newTab/);
    assert.match(TRUST, /\{\.\.\.\(newTab \? \{ target: "_blank", rel: "noopener noreferrer" \} : \{\}\)\}/);
  });

  test("and Source opens that same page", () => {
    assert.match(HOME, /openUrl: e\.bookingUrl,/);
  });

  test("a curation card is NOT turned into an outbound link by this", () => {
    assert.ok(!/newTab\s*$/m.test(TRUST.slice(TRUST.indexOf("const capsule"))),
      "newTab is opt-in; curation cards still link inside Ally");
  });

  test("the reason is never empty - PickCard throws on one by design", () => {
    assert.match(HOME, /reason=\{e\.placeName \? `Happening at \$\{e\.placeName\}` : "Happening near you"\}/);
  });
});
