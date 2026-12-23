/* PM 2026-12-21: the sentence should read

     "What I like most about {native city} and {city I MOVED from or
      will MOVE from} ..."

   The second half has now been each of the three things it could be,
   and the history is the argument for this one.

   It began generic - "my native place and {settle-in city}" - because
   when the starter was written the native place was answered on the line
   ABOVE it, inside the same box, and so was not known here. On
   2026-12-20 the native place became a wired question asked BEFORE this
   round, so that half could be named, and the other half was swapped
   from the city they came FROM to the city they are moving TO.

   That was wrong for the commonest case on this screen. Most people
   filling in Tell Me About Yourself have not arrived yet - the round
   before it asks whether they have even moved - so it invited them to
   say what they like about a city they have never lived in. A live
   profile showed it: "What I like most about Hamirpur and Bengaluru
   is ...", answered by somebody still in Himachal.

   Home against the place they are leaving is a comparison they can
   actually make.

   Run: node --test tests/unit/native-place-likes-seed.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ABOUT_YOU_CHIPS, aboutYouSeed } from "../../src/frontend/lib/onboarding.ts";

const SEED = ABOUT_YOU_CHIPS.find((c) => c.key === "native_place_likes")!.seed;
const say = (a: Record<string, string>) => aboutYouSeed(SEED, a as never);

/** The live answers from the 2026-12-21 report. */
const ORRI = { native_place: "Hamirpur, Himachal Pradesh", city: "Bengaluru",
               moved_from: "Mandi, Himachal Pradesh" };

describe("it names their native city and the city they moved FROM", () => {
  test("THE REPORTED SENTENCE, corrected", () => {
    assert.equal(say(ORRI), "What I like most about Hamirpur and Mandi is ");
  });

  test("the city they are moving TO is not in it", () => {
    assert.ok(!/Bengaluru/.test(say(ORRI)),
      "they have not arrived - there is nothing yet to like about it");
  });

  test("both, when both are known", () => {
    assert.equal(
      say({ native_place: "Kollam, Kerala", city: "Gurugram", moved_from: "Bokaro Steel City, Jharkhand" }),
      "What I like most about Kollam and Bokaro Steel City is ");
  });

  test("the state is dropped - a person says the city", () => {
    assert.match(say({ native_place: "Kollam, Kerala", moved_from: "Bokaro Steel City, Jharkhand" }),
      /about Kollam and Bokaro Steel City/);
  });

  test("a native place that is only a state still reads", () => {
    assert.equal(say({ native_place: "Kerala", moved_from: "Bokaro Steel City, Jharkhand" }),
      "What I like most about Kerala and Bokaro Steel City is ");
  });

  test("and the same place twice is still honest - some people never left", () => {
    assert.equal(say({ native_place: "Kollam, Kerala", moved_from: "Kollam, Kerala" }),
      "What I like most about Kollam and Kollam is ");
  });
});

describe("and it still reads when something is missing", () => {
  test("no native place yet - the generic half", () => {
    assert.equal(say({ moved_from: "Bokaro Steel City, Jharkhand" }),
      "What I like most about my native place and Bokaro Steel City is ");
  });

  test("no moved-from yet", () => {
    assert.equal(say({ native_place: "Kollam, Kerala" }),
      "What I like most about Kollam and where I moved from is ");
  });

  test("neither", () => {
    assert.equal(say({}),
      "What I like most about my native place and where I moved from is ");
  });

  test("no brace ever reaches the screen", () => {
    for (const a of [ORRI, { native_place: "Kollam, Kerala" }, { moved_from: "Mandi" }, {}])
      assert.ok(!/[{}]/.test(say(a)), `a placeholder leaked: ${say(a)}`);
  });
});

describe("the seed itself", () => {
  test("uses the native and moved-from placeholders, not the settle-in city", () => {
    assert.match(SEED, /\{nativePlace\}/);
    assert.match(SEED, /\{movedFrom\}/);
    assert.ok(!/\{city\}/.test(SEED), "the destination is not what this sentence compares");
  });
});
