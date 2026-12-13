/* PM 2026-12-13 on the Tell Me About Yourself starters: "the pins that we
   are showing, like weekends, weekdays, maybe we can phrase it better and
   show on what do you do on weekdays ... It could be on weekends I like
   to, on weekdays I normally ... We can start the sentence and let the
   user provide answer to that" - then their own list of the exact
   wording, with the city and the app name written into it.

   The defect was not the count, it was two styles in one row. Eight
   starters were speakable sentences ("Weekdays, I usually "); eight were
   label-colon-fragment ("Food: I love ", "Single or married: I'm "),
   which nobody says out loud - and this is the screen people SPEAK at. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ABOUT_YOU_CHIPS, aboutYouChipsInOrder, aboutYouSeed } from "../../src/frontend/lib/onboarding.ts";

const WITH_CITY = { city: "Kohima" } as never;

describe("every starter is a sentence a person could finish out loud", () => {
  test("none is a label with a colon stuck in front of a fragment", () => {
    const offenders = ABOUT_YOU_CHIPS
      .filter((c) => /^[A-Z][^:]{0,24}:/.test(c.seed))
      .map((c) => `${c.key}: "${c.seed}"`);
    assert.deepEqual(offenders, [],
      "a starter like \"Food: I love \" cannot be spoken, and this screen is spoken at");
  });

  test("each one ends ready to be continued", () => {
    for (const c of ABOUT_YOU_CHIPS)
      assert.ok(c.seed.endsWith(" "), `${c.key} must leave room for the answer`);
  });

  test("the exact wording the PM gave", () => {
    const seed = (k: string) => ABOUT_YOU_CHIPS.find((c) => c.key === k)!.seed;
    assert.equal(seed("weekdays"), "On weekdays I normally ");
    assert.equal(seed("weekends"), "On weekends I like to ");
    assert.equal(seed("food_veg"), "When it comes to food, I love ");
    assert.equal(seed("meeting_people"), "Personality wise, I am ");
  });

  test("a bracketed hint says what is wanted, where the sentence alone would not", () => {
    for (const key of ["languages", "marital_status", "occupation", "native_place",
                       "open_to_meet", "moved_with"])
      assert.match(ABOUT_YOU_CHIPS.find((c) => c.key === key)!.seed, /\(/,
        `${key} needs its hint - the sentence alone does not say what to answer`);
  });
});

describe("the live values, and the order they are offered in", () => {
  test("the city is the person's own, and the app is named", () => {
    assert.equal(aboutYouSeed("I moved or will move to {city} because ", WITH_CITY),
      "I moved or will move to Kohima because ");
    assert.equal(aboutYouSeed("What I'm hoping for from {app} is ", WITH_CITY),
      "What I'm hoping for from Ally is ");
  });

  test("no brace ever reaches the screen, even before a city is known", () => {
    for (const c of ABOUT_YOU_CHIPS) {
      assert.ok(!/[{}]/.test(aboutYouSeed(c.seed, WITH_CITY)), `${c.key} leaked a placeholder`);
      assert.ok(!/[{}]/.test(aboutYouSeed(c.seed, {} as never)), `${c.key} leaked with no city`);
    }
    assert.equal(aboutYouSeed("I live in {city} ", {} as never), "I live in the city ");
  });

  test("the native-place follow-up sits right after it (PM 2026-12-13)", () => {
    const keys = aboutYouChipsInOrder().map((c) => c.key);
    assert.equal(keys[keys.indexOf("native_place") + 1], "native_place_likes",
      "4. What I like most about ... comes straight after 3. I'm originally from ...");
  });

  test("it names the city they came FROM, which is known by then", () => {
    const seed = ABOUT_YOU_CHIPS.find((c) => c.key === "native_place_likes")!.seed;
    assert.equal(aboutYouSeed(seed, { moved_from: "Kavaratti, Lakshadweep" } as never),
      "What I like most about my native place and Kavaratti is ");
    /* Their NATIVE place is answered on the line above, inside the same
       box, so it is not in `answers` yet and that half stays generic. */
    assert.ok(seed.includes("my native place"), "the native half is not templated");
  });

  test("and reads as English when the from-city is not known", () => {
    const seed = ABOUT_YOU_CHIPS.find((c) => c.key === "native_place_likes")!.seed;
    assert.equal(aboutYouSeed(seed, {} as never),
      "What I like most about my native place and where I moved from is ");
  });

  test("a newcomer who has not arrived gets eighteen sentences", () => {
    const her = { city: "Mamit", moved_from: "Kavaratti, Lakshadweep",
      is_new: "Yes, I'm new here", arrived_on: "Not arrived yet" } as never;
    const mine = aboutYouChipsInOrder().filter((c) => !c.onlyWhen || c.onlyWhen(her));
    /* 18 -> 17 on 2026-12-13: the gender starter was removed (PM:
       "Remove gender question from 'tell me about yourself'") after the
       native-place follow-up had taken it to eighteen. */
    assert.equal(mine.length, 17, "eighteen, less the gender starter");
    assert.equal(mine[3]!.key, "native_place_likes", "and it is the fourth");
  });

  test("the order tells the PM's story: the move, then them, then their days", () => {
    const keys = aboutYouChipsInOrder().map((c) => c.key);
    assert.equal(keys[0], "moved_reason", "the move comes first");
    assert.ok(keys.indexOf("native_place") < keys.indexOf("weekdays"), "who before days");
    assert.ok(keys.indexOf("weekends") < keys.indexOf("food_veg"), "days before tastes");
    assert.ok(keys.indexOf("hopes") > keys.indexOf("absolute_nos"), "what they want, near the end");
  });

  test("ordering never drops a starter, including one nobody listed", () => {
    assert.equal(aboutYouChipsInOrder().length, ABOUT_YOU_CHIPS.length);
    assert.deepEqual(
      [...aboutYouChipsInOrder().map((c) => c.key)].sort(),
      [...ABOUT_YOU_CHIPS.map((c) => c.key)].sort(),
      "a chip missing from the order list must still reach the screen");
  });

  test("no two starters ask the same thing (the standing no-duplication rule)", () => {
    const keys = ABOUT_YOU_CHIPS.map((c) => c.key);
    assert.equal(new Set(keys).size, keys.length);
    const seeds = ABOUT_YOU_CHIPS.map((c) => c.seed.toLowerCase());
    assert.equal(new Set(seeds).size, seeds.length, "two chips with one wording is one chip too many");
  });
});
