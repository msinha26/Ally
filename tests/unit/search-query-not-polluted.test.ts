/* PM report 2026-12-27, two complaints about the Home chatbot that turn
   out to share one cause.

   (a) She asked "I want to know of good acting classes in anand" and Ally
       said it had no reliable answer - while a plain web search answers it
       easily.
   (b) She typed "test" and got a confident recommendation about outdoor
       dance activities.

   8ecc85a added her LIKES to the search query and re-ranked results by
   them. Measured against the live Brave API with her real profile
   (likes: acting, dance):

     "I want to know of good acting classes in anand Anand Acting dance"
        -> #1 "Top Dance Classes For Bollywood in Anand"
     "I want to know of good acting classes in anand"
        -> #1 "Acting Schools in Anand | Acting Classes Anand"

   So the likes pushed DANCE to the top of an ACTING question, and the
   model - correctly - would not answer a question about acting classes
   from dance-class results. The same injection is why "test" produced an
   answer at all: "test Anand Acting dance" is a meaningful query even
   though "test" is not a question.

   A person's interests belong in HOW results are ordered, never in WHAT
   was asked. The absolute-nos demotion stays: not showing somebody the
   thing they said they cannot stand is a preference, not a relevance
   claim.

   Run: node --test --experimental-strip-types tests/unit/search-query-not-polluted.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rankResultsByProfile } from "../../src/frontend/lib/webSearch.ts";

const SRC = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/webSearch.ts"), "utf8");

const r = (title: string, description = "") =>
  ({ title, description, url: `https://x/${encodeURIComponent(title)}` });

describe("the question asked is the question searched", () => {
  test("the person's likes are NOT appended to the query", () => {
    const fn = SRC.slice(SRC.indexOf("export async function searchForCityQuestion"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    const qLine = /const q = [^;]+;/.exec(body);
    assert.ok(qLine, "the query construction must be findable");
    assert.doesNotMatch(qLine![0], /like/i,
      "likes in the query turned an acting question into a dance search");
    assert.doesNotMatch(body, /prefs\?\.likes[^)]*\)\s*\.filter\(Boolean\)[\s\S]{0,60}join/,
      "no likes string may be built for the query at all");
  });

  test("the city is not repeated when the question already names it", () => {
    const fn = SRC.slice(SRC.indexOf("export async function searchForCityQuestion"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /alreadyNamesCity|includes\(cityName/i,
      "'acting classes in anand' + 'Anand' searched the city twice");
  });
});

describe("likes order results, they do not override relevance", () => {
  test("an exact match for what was ASKED is not pushed below a like", () => {
    /* The reported case: an acting question, a profile that also likes
       dance, and a dance result that would otherwise outrank the acting
       school she asked for. */
    const results = [
      r("Acting Schools in Anand", "acting classes and theatre workshops"),
      r("Top Dance Classes For Bollywood in Anand", "dance academy"),
    ];
    const ranked = rankResultsByProfile(results, ["acting", "dance"], []);
    assert.equal(ranked[0]!.title, "Acting Schools in Anand",
      "the search engine's own top result must not be demoted by a side interest");
  });

  test("an absolute-no is still demoted - that is a preference, not relevance", () => {
    const results = [
      r("Loud nightclub night", "nightclub"),
      r("Quiet garden cafe", "garden"),
    ];
    const ranked = rankResultsByProfile(results, [], ["nightclub"]);
    assert.equal(ranked[0]!.title, "Quiet garden cafe");
  });

  test("with no profile at all the engine's order is preserved exactly", () => {
    const results = [r("first"), r("second"), r("third")];
    assert.deepEqual(
      rankResultsByProfile(results, [], []).map((x) => x.title),
      ["first", "second", "third"]);
  });
});
