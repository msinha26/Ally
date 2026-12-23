/* The third rail, and the one rule the other two already have.
 
   PM 2026-12-17, constitutional: "curation must NEVER vanish on like/dislike
   clicks." Essentials and For You each get a last-good list and an
   order-preserving merge. Events had neither: it is not in HOME_LIST_IDS, so
   safeRail's fallback for it was a literal `[]` - one throw, or one empty
   search while a key is rate-limited, and the whole rail reads "Nothing on
   just yet" even though something IS on.
 
   And two things suppressed events that should have shown:
 
     - the venue dedupe matched against the WHOLE Essentials list while Home
       renders only its first four, so an event at a venue sitting ninth and
       invisible was removed from the events rail as a "duplicate" of
       something the person could not see; and
     - nothing ranked events by what the person actually said they like, so
       relevance was proximity alone.
 
   Stale events are the opposite failure, so the fallback is never allowed to
   show something already over. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  ESSENTIALS_SHOWN, rankEvents, stillUpcoming, withoutShownVenues,
} from "../../src/frontend/lib/home-rails.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const STORE = readFileSync(join(root, "lib", "store.ts"), "utf8");
const PAGE = readFileSync(join(root, "app", "(app)", "home", "page.tsx"), "utf8");

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ev = (title: string, startsAt: string, placeName = "") =>
  ({ title, startsAt, placeName, bookingUrl: "https://x" });
const titles = (xs: Array<{ title: string }>) => xs.map((x) => x.title).join(",");

describe("the display cap is one number, shared", () => {
  test("Home opens at the number the store dedupes against", () => {
    /* 4 -> 5 on 2026-12-21 (PM: "by default show 5 essentials"). The
       number is shared, never retyped: For You excludes exactly the
       essentials Home shows by default. */
    assert.equal(ESSENTIALS_SHOWN, 5);
    assert.match(PAGE, /basics\.slice\(0, ESSENTIALS_SHOWN\)/,
      "the page must not retype the cap the store dedupes against");
    /* PM 2026-12-21: the heading moved INSIDE ShowMore so "See all" can
       sit at the right-hand end of the heading row. The number is still
       the shared one, which is what this pins. */
    assert.match(PAGE, /<ShowMore initial=\{ESSENTIALS_SHOWN\} label="essentials" heading=\{essentialsHeading\}>/);
  });

  test("ONE RAIL EACH SURVIVES \"See all\" (PM 2026-12-14, still)", () => {
    /* "See all" can now reach every essential there is, past the five the
       store excluded - so the tail is deduplicated where it becomes
       visible, against what For You is actually showing. */
    assert.match(PAGE, /const onForYou = new Set\(picks\.map\(\(pk\) => pk\.placeId\)\.filter\(Boolean\) as string\[\]\);/);
    assert.match(PAGE, /\.\.\.basics\.slice\(ESSENTIALS_SHOWN\)\.filter\(\(pk\) => !onForYou\.has\(pk\.placeId \?\? ""\)\),/);
  });

  test("and it is the TAIL that gives way, never For You", () => {
    /* Excluding the whole essentials list from For You is the thing the
       PM reported on 2026-12-20: "a place sitting ninth in Essentials
       silently thinned For You". */
    assert.match(PAGE, /THE TAIL GIVES WAY, NOT FOR YOU/);
    assert.match(PAGE, /\.\.\.basics\.slice\(0, ESSENTIALS_SHOWN\),/,
      "the first five are untouched - the store has already kept them off For You");
  });
});

describe("an event is not hidden by a place the person cannot see", () => {
  test("only venues actually on screen suppress an event", () => {
    const events = [ev("Open mic", at(1), "Blue Tokai"), ev("Market", at(2), "City Mall")];
    assert.equal(titles(withoutShownVenues(events, ["Blue Tokai"])), "Market");
  });

  test("matching ignores case and padding, as it always did", () => {
    const events = [ev("Open mic", at(1), " blue tokai ")];
    assert.equal(withoutShownVenues(events, ["Blue Tokai"]).length, 0);
  });

  test("an event with no venue is never suppressed", () => {
    assert.equal(withoutShownVenues([ev("Parade", at(1), "")], ["Blue Tokai"]).length, 1);
  });

  test("the store dedupes against the DISPLAYED picks, not the whole list", () => {
    assert.match(STORE, /withoutShownVenues\(/, "the events rail must use the shared rule");
    assert.match(STORE, /slice\(0, ESSENTIALS_SHOWN\)/,
      "an invisible ninth Essential must not suppress an event");
  });
});

describe("what the person said they like comes first", () => {
  test("an interest match outranks a sooner event that matches nothing", () => {
    const events = [ev("Chess club", at(1)), ev("Live music night", at(5))];
    assert.equal(titles(rankEvents(events, ["Live music"])), "Live music night,Chess club");
  });

  test("the venue counts as well as the title", () => {
    const events = [ev("Saturday session", at(4), "The Jazz Room"), ev("Talk", at(1))];
    assert.equal(titles(rankEvents(events, ["jazz"])), "Saturday session,Talk");
  });

  test("a plural interest still matches its singular, and the other way", () => {
    assert.equal(titles(rankEvents([ev("Pottery workshops", at(3)), ev("X", at(1))], ["workshop"])),
      "Pottery workshops,X");
    assert.equal(titles(rankEvents([ev("Food market", at(3)), ev("X", at(1))], ["markets"])),
      "Food market,X");
  });

  test("within a group, the soonest is first", () => {
    const events = [ev("Later gig", at(6), "Jazz Room"), ev("Sooner gig", at(2), "Jazz Room"),
                    ev("Later talk", at(5)), ev("Sooner talk", at(3))];
    assert.equal(titles(rankEvents(events, ["jazz"])),
      "Sooner gig,Later gig,Sooner talk,Later talk");
  });

  test("with nothing said, it is simply soonest first", () => {
    const events = [ev("C", at(9)), ev("A", at(1)), ev("B", at(4))];
    assert.equal(titles(rankEvents(events, [])), "A,B,C");
  });

  test("a short or empty interest tag never matches everything", () => {
    const events = [ev("C", at(9)), ev("A", at(1))];
    assert.equal(titles(rankEvents(events, ["", " ", "a"])), "A,C");
  });

  test("an unparseable date sorts last rather than throwing", () => {
    const events = [ev("Broken", "not a date"), ev("Good", at(2))];
    assert.equal(titles(rankEvents(events, [])), "Good,Broken");
  });

  test("nothing is dropped by ranking", () => {
    const events = [ev("A", at(1)), ev("B", at(2)), ev("C", at(3))];
    assert.equal(rankEvents(events, ["nothing matches"]).length, 3);
  });
});

describe("a blank search does not blank the rail, and never revives a stale event", () => {
  test("an event already over is not brought back", () => {
    const kept = stillUpcoming([ev("Over", at(-4)), ev("Tonight", at(-0.2)), ev("Soon", at(3))]);
    assert.equal(titles(kept), "Tonight,Soon", "a day of grace, as PRD 11.5 allows");
  });

  test("an unparseable date is not revived", () => {
    assert.equal(stillUpcoming([ev("Broken", "not a date")]).length, 0);
  });

  test("the store keeps a last good events list and the page falls back to it", () => {
    assert.match(STORE, /lastGoodHomeEvents/, "events need the protection the other rails have");
    assert.ok(!/safeRail\(eventsForHome\(\), \[\] as/.test(PAGE),
      "an empty literal fallback is what blanked the rail");
    assert.match(PAGE, /safeRail\(eventsForHome\(\), lastGoodHomeEvents\(\)\)/);
  });
});

describe("For You is not thinned by Essentials the person cannot see", () => {
  test("the exclude list is the displayed Essentials only", () => {
    const forYou = /export async function forYou\(\)[\s\S]*?\n  const id = homeListId/.exec(STORE)?.[0] ?? "";
    assert.ok(forYou, "forYou must be findable");
    assert.match(forYou, /slice\(0, ESSENTIALS_SHOWN\)/,
      "a place sitting ninth in Essentials is invisible, so it must not be taken off For You");
  });
});
