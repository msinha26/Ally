/* PM report 2026-12-27: "Essentials and non-essentials cannot display the
   same overlapping curation item. Why is Sayaji Paper Pvt. Ltd. displayed
   in essentials as well as in non-essentials?"

   forYou() already excludes what Essentials shows. The duplicate came in
   AFTER that, from withSavedPicks: it re-adds a bookmarked place that is
   missing from the rail it is handed, and Home handed it each rail
   separately. A place sitting in Essentials is by definition missing from
   For You, so the bookmark was appended there too - which is why the
   duplicated card was always the bookmarked one.

   Run: node --test --experimental-strip-types tests/unit/rails-no-overlap.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const HOME = readFileSync(
  new URL("../../src/frontend/app/(app)/home/page.tsx", import.meta.url), "utf8");
const STORE = readFileSync(
  new URL("../../src/frontend/lib/store.ts", import.meta.url), "utf8");

describe("one place, one rail", () => {
  test("withSavedPicks can be told what the other rail already shows", () => {
    assert.match(STORE, /export function withSavedPicks\(rail: Pick\[\], alsoShown\?: ReadonlySet<string>\)/);
    assert.match(STORE, /if \(alsoShown\) for \(const p of alsoShown\) inRail\.add\(p\);/,
      "those places must count as already in the rail, so nothing is appended for them");
  });

  test("Home settles Essentials first and passes it down", () => {
    const basicsAt = HOME.indexOf("const basics = withSavedPicks(");
    const picksAt = HOME.indexOf("const picks = withSavedPicks(");
    assert.ok(basicsAt !== -1 && picksAt !== -1);
    assert.ok(basicsAt < picksAt, "Essentials is built first - a basic need outranks exploring");
    assert.match(HOME, /const shownOnBasics = new Set\(basics\.map\(\(p\) => p\.placeId\)/);
    assert.match(HOME, /await safeRail\(forYou\(\), lastGoodHomeList\("r-foryou"\)\),\s*\n\s*shownOnBasics,/);
  });

  test("and enforces the rule outright, whatever produced the overlap", () => {
    assert.match(HOME, /\.filter\(\(p\) => !p\.placeId \|\| !shownOnBasics\.has\(p\.placeId\)\)/,
      "a duplicate from any other route - a stale cached list, say - is still dropped");
  });

  test("a pick with NO place is never dropped by that filter", () => {
    /* Events and unbacked rows carry placeId null; two of them are not
       duplicates of each other, and the filter must not eat them. */
    assert.match(HOME, /!p\.placeId \|\|/, "no placeId means the rule cannot apply");
  });

  test("the bookmark still cannot vanish from Home - it moves, it does not go", () => {
    /* withSavedPicks still appends when the place is on NEITHER rail. */
    assert.match(STORE, /if \(!s2\.placeId \|\| !isSavedPlace\(s2\.placeId\) \|\| inRail\.has\(s2\.placeId\)\) continue;/);
  });
});
