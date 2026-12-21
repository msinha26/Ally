/* PM report 2026-12-21, with the screenshot: Home, area HSR Layout.
   Essentials held ONE card. "You might like to explore these" held ONE.
   Events said "Nothing on just yet".

     "Troubleshoot why recommendation for HSR layout is less AND FIX THE
      CODE TO ENSURE THAT CORRECT RECOMMENDATION IS DISPLAYED FOR
      ESSENTIALS, NON ESSENTIALS AND EVENTS?"

   Measured against the LIVE Places API for HSR Layout rather than guessed
   at, two faults, both in code that had nothing to do with the area:

   (1) A CLOSING TIME PAST MIDNIGHT READ AS A CLOSING TIME BEFORE OPENING.
       "08:00"-"00:00" gave close = 0, so every arrival time was "after
       closing" and McDonald's was excluded around the clock. Same for
       07:00-02:00, 05:00-01:00, 09:00-01:00 - four of the twenty
       candidates, and precisely the ones open longest.

   (2) "CLOSED RIGHT NOW" WAS A HARD FILTER ON A BROWSING RAIL. Of twenty
       essentials fetched, nineteen were dropped as closed_that_day and
       the one survivor was the 24-hour hospital. At 10am it kept ten of
       twenty; after midnight, one. The standing rule is that curation
       must NEVER vanish (PM 2026-12-17), and the clock is not one of
       R-13's hard filters - those are what the PERSON decided.

   (3) And why the rail was thin even when nothing was shut: sixteen
       essential kinds went out as ONE 20-result call, and Google answers
       with the most PROMINENT places across all of them. HSR Layout
       returned twenty shops - a DMart, a Zudio, a Decathlon, a Skoda
       showroom - and no pharmacy, school, park, bus stand, clinic or
       salon at all.

   Run: node --test tests/unit/curation-underfilled.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { practicalFit, asksAboutNow, ESSENTIAL_CATEGORIES, NON_ESSENTIAL_CATEGORIES } from "../../src/frontend/lib/rules.ts";
import { categoryGroups, CATEGORIES_PER_GROUP, PER_GROUP_RESULTS, SINGLE_CALL_MAX }
  from "../../src/frontend/lib/home-rails.ts";

const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

const open = (hours: [string, string] | null, at: number) =>
  practicalFit({ hours, arriveAtMinutes: at, minStayMinutes: null,
    priceMinor: null, budgetMinor: null, distanceM: 500, radiusKm: 5 }).ok;
const hm = (h: number, m = 0) => h * 60 + m;

describe("(1) a place open past midnight is open, not shut all day", () => {
  test("THE WORST CASE: closing at 00:00 excluded it twenty-four hours a day", () => {
    /* McDonald's, HSR Layout, from the live payload: ["08:00","00:00"].
       toMinutes("00:00") is 0, so EVERY arrival was after closing. */
    assert.ok(open(["08:00", "00:00"], hm(9)), "nine in the morning");
    assert.ok(open(["08:00", "00:00"], hm(23)), "eleven at night");
    assert.ok(open(["08:00", "00:00"], hm(13)), "the middle of the day");
  });

  test("and it is still SHUT in the small hours, which is the point", () => {
    assert.ok(!open(["08:00", "00:00"], hm(0, 30)), "half past midnight, after closing");
    assert.ok(!open(["08:00", "00:00"], hm(7)), "an hour before it opens");
  });

  test("the other three the live payload carried", () => {
    assert.ok(open(["07:00", "02:00"], hm(8)), "HSR High Street, morning");
    assert.ok(open(["07:00", "02:00"], hm(23, 59)), "just before midnight");
    assert.ok(open(["07:00", "02:00"], hm(1)), "one in the morning is still last night");
    assert.ok(!open(["07:00", "02:00"], hm(4)), "four is not");
    assert.ok(open(["05:00", "01:00"], hm(0, 30)), "Irani Chai, half past midnight");
    assert.ok(open(["09:00", "01:00"], hm(0, 45)), "Glens Bakehouse, quarter to one");
  });

  test("an ordinary daytime window is unchanged", () => {
    assert.ok(open(["09:00", "21:00"], hm(10)));
    assert.ok(!open(["09:00", "21:00"], hm(21, 40)), "after closing");
    assert.ok(!open(["09:00", "21:00"], hm(1)), "the small hours are not inside it");
    assert.ok(!open(null, hm(12)), "no hours for that weekday is still closed");
  });

  test("a stay window measures against the REAL close, past midnight included", () => {
    const stay = (hours: [string, string], at: number, mins: number) =>
      practicalFit({ hours, arriveAtMinutes: at, minStayMinutes: mins,
        priceMinor: null, budgetMinor: null, distanceM: 500, radiusKm: 5 });
    assert.ok(stay(["18:00", "02:00"], hm(23), 120).ok, "three hours left, not minus twenty-one");
    assert.equal(stay(["18:00", "02:00"], hm(1, 30), 120).ok, false, "half an hour left");
  });
});

describe("(2) a browsing rail carries a place that is shut right now", () => {
  test("Home's rails rank a shut place down; they never drop it", () => {
    assert.match(STORE, /const browsing = isHomeListRequest\(req\.id\)/,
      "the rail knows whether it is a browsing list or an outing now");
    assert.match(STORE, /const shutNow = !fit\.ok\s*\n?\s*&& \(fit\.reason === "closed_that_day" \|\| fit\.reason === "closes_too_soon"\)/,
      "closed-now is identified, not conflated with too_far or over_budget");
    assert.match(STORE, /if \(!fit\.ok && !\(browsing && shutNow\)\) continue;/,
      "on a browsing rail a shut place survives the filter");
  });

  test("distance and budget stay HARD - they do not change while someone reads", () => {
    const far = practicalFit({ hours: ["09:00", "21:00"], arriveAtMinutes: hm(10),
      minStayMinutes: null, priceMinor: null, budgetMinor: null, distanceM: 90_000, radiusKm: 5 });
    assert.deepEqual(far, { ok: false, reason: "too_far" },
      "too_far is not in the carried set, so it still removes the candidate");
    const dear = practicalFit({ hours: ["09:00", "21:00"], arriveAtMinutes: hm(10),
      minStayMinutes: null, priceMinor: 5000, budgetMinor: 1000, distanceM: 500, radiusKm: 5 });
    assert.deepEqual(dear, { ok: false, reason: "over_budget" });
  });

  test("the open ones lead, and the model's own order survives inside each group", () => {
    /* 2026-12-21: the two-way partition became a three-key grouping when
       the area filter turned into a ranking too (PM: "fill up with
       nearby places from the next locality"). This area's own lead,
       then open before shut. Array.prototype.sort is stable, so the
       ranker's order still decides within each group. */
    assert.match(STORE, /\(k\.outsideArea \? 2 : 0\) \+ \(k\.shutNow \? 1 : 0\)/,
      "open before shut, inside each area group");
    assert.match(STORE, /\[\.\.\.ordered\]\.sort\(\(x, y\) => groupOf\(x\) - groupOf\(y\)\)/,
      "a stable sort, not a re-rank - the ranker chose the order");
  });

  test("a TYPED question still cares what is open: that one is about now", () => {
    assert.ok(!/const browsing = true/.test(STORE),
      "browsing is a property of the request, never hardcoded on");
  });
});

describe("(3) sixteen kinds are not asked for in one twenty-result call", () => {
  test("one kind per call, so nothing can crowd anything out", () => {
    assert.equal(CATEGORIES_PER_GROUP, 1,
      "at three a call, grocery still ate school and hospital still ate physio");
    const groups = categoryGroups([...ESSENTIAL_CATEGORIES]);
    assert.equal(groups.length, ESSENTIAL_CATEGORIES.length, "one group per kind");
    assert.deepEqual(groups.flat().sort(), [...ESSENTIAL_CATEGORIES].sort(),
      "every kind is asked for, exactly once");
  });

  test("a SHORT list is still one call - the explore rail buys nothing by splitting", () => {
    assert.ok(NON_ESSENTIAL_CATEGORIES.length <= SINGLE_CALL_MAX);
    assert.deepEqual(categoryGroups([...NON_ESSENTIAL_CATEGORIES]), [[...NON_ESSENTIAL_CATEGORIES]],
      "malls, cafes and eateries spread fairly on their own");
    assert.deepEqual(categoryGroups([]), [], "nothing asked for is no calls, not an empty one");
  });

  test("the calls go out together, not one after another", () => {
    assert.match(STORE, /await Promise\.all\(groups\.map\(\(group\) => placesClient\(\)\.searchNearby/,
      "sixteen round trips on a screen that must not wait (PM 2026-12-16)");
  });

  test("ALLY'S categories are sent, never Google's types - the client converts", () => {
    assert.ok(!/categoryGroups\(wantedCats, placesTypes\)/.test(STORE),
      "handing the client types would convert twice and match nothing");
    assert.match(STORE, /const groups = categoryGroups\(wantedCats\);/);
  });

  test("a place answering two kinds is one candidate, not two", () => {
    assert.match(STORE, /if \(seenIds\.has\(place\.id\)\) continue;/,
      "merged on first sighting, in the order the kinds were asked for");
  });

  test("the per-call quota is small enough that one kind cannot refill the rail", () => {
    assert.ok(PER_GROUP_RESULTS > 0 && PER_GROUP_RESULTS < 20);
  });
});

/* PM 2026-12-21, verbatim: "if user types 'where can I get a coffee now?'
   --> Then we should consider the timing, i.e. whether it is open now or
   not. But if the question is generic such as 'where can I find coffee?
   where can I find thE best burgers? then do not filter out results on
   timing."

   The first cut of the fix above keyed the clock off the ROUTE - Home's
   rails browsed, everything typed was an errand. That is one question
   too many lumped in: "where can I find the best burgers?" is a person
   learning their neighbourhood, and the best burgers are still the best
   burgers at midnight. The asking decides. */
describe("the clock follows the QUESTION, not the screen it was typed on", () => {
  test("THE PM'S OWN THREE, verbatim", () => {
    assert.ok(asksAboutNow("where can I get a coffee now?"), "mind the clock");
    assert.ok(!asksAboutNow("where can I find coffee?"), "do not filter on timing");
    assert.ok(!asksAboutNow("where can I find thE best burgers?"), "nor here");
  });

  test("the words that name a time", () => {
    for (const q of ["anywhere open now", "is it still open", "what's on tonight",
                     "somewhere to eat right now", "a chemist today",
                     "currently open pharmacies", "I need a barber immediately",
                     "koi cafe abhi khula hai"])
      assert.ok(asksAboutNow(q), `"${q}" is about now`);
  });

  test("and the words that only sound urgent - an errand is not a time", () => {
    /* "I need a good barber" is not a question about now; a rail emptied
       because somebody typed "need" would be the same defect again. */
    for (const q of ["I need a good barber", "quick lunch places",
                     "best burgers nearby", "where do people buy groceries",
                     "a quiet cafe to work from", "gyms in my area"])
      assert.ok(!asksAboutNow(q), `"${q}" names no time`);
  });

  test("no word matches inside a longer one", () => {
    assert.ok(!asksAboutNow("where can I find snow?"), "snow is not now");
    assert.ok(!asksAboutNow("do you know a good dentist"), "know is not now");
    assert.ok(!asksAboutNow("best todays-special thalis"), "nor inside a hyphenated word");
  });

  test("Home's rails ask nothing, so they are never about now", () => {
    assert.ok(!asksAboutNow("places near me that suit how I like to spend time"),
      "the For You rail's own wording");
    assert.match(STORE, /const browsing = isHomeListRequest\(req\.id\) \|\| !rules\.asksAboutNow\(req\.questionText\)/,
      "a home rail browses whatever it is worded as; a typed question is read");
  });

  test("the vocabulary is in CODE, never in a prompt (constitution 6)", () => {
    const rules = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "rules.ts"), "utf8");
    assert.match(rules, /export function asksAboutNow/,
      "which places a person is shown is not a judgement to delegate");
  });
});
