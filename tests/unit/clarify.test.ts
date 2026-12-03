/* The onboarding clarifier: free text mapped back to structured fields, and
 * the one deep-dive follow-up an answer owes when it covers a topic but
 * leaves the stored value unpinned.
 *
 * Run: node --test tests/unit/clarify.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { AREAS, MULTI_SEP, joinedMulti, type Answers } from "../../src/frontend/lib/onboarding.ts";
import { coveredBy } from "../../src/frontend/lib/coverage.ts";
import {
  areasIn, drinkIn, eatingIn, extractFields, followUpFor, notedLines, sanitizeExtracted,
  validSkips, type UpcomingQuestion,
} from "../../src/frontend/lib/clarify.ts";

/* ------------------------------------------------------- extraction --- */

describe("areas in free text", () => {
  test("a named area is found", () => {
    assert.deepEqual(areasIn("I found a flat in Koramangala"), ["Koramangala"]);
  });

  test("several areas, in catalogue order, never twice", () => {
    assert.deepEqual(areasIn("Whitefield or HSR Layout, maybe Whitefield again"), ["HSR Layout", "Whitefield"]);
  });

  test("no area, no match — 'Not sure yet' is not an area", () => {
    assert.deepEqual(areasIn("haven't picked the area yet, not sure yet"), []);
  });

  test("an area name inside another word does not count", () => {
    assert.deepEqual(areasIn("I stay near Jayanagar metro"), ["Jayanagar"]);
    assert.deepEqual(areasIn("Marathahallikere is a lake"), []);
  });
});

describe("eating preferences in free text", () => {
  test("vegetarian stances map to the stored labels", () => {
    assert.deepEqual(eatingIn("I'm a pure vegetarian"), ["Veg only"]);
    assert.deepEqual(eatingIn("eggs are fine, no meat"), ["Eggitarian"]);
    assert.deepEqual(eatingIn("I eat chicken and fish"), ["Chicken and fish, no red meat"]);
    assert.deepEqual(eatingIn("mutton and beef, no problem"), ["Non-veg, red meat too"]);
  });

  test("several at once, and cuisines too", () => {
    assert.deepEqual(eatingIn("eggitarian, mostly North Indian at home"), ["Eggitarian", "North Indian"]);
  });

  test("food mentioned without a stance matches nothing", () => {
    assert.deepEqual(eatingIn("I love food, I eat everything"), []);
  });
});

describe("drink styles in free text", () => {
  test("specific styles win over the plain word", () => {
    assert.equal(drinkIn("black coffee, no sugar"), "Black coffee");
    assert.equal(drinkIn("filter coffee is the best"), "Filter coffee");
    assert.equal(drinkIn("green tea mostly"), "Green tea");
    assert.equal(drinkIn("chai twice a day"), "Chai");
  });

  test("a plain coffee or tea still maps", () => {
    assert.equal(drinkIn("just coffee"), "Coffee");
    assert.equal(drinkIn("tea in the evening"), "Tea");
  });

  test("none of it is an answer too", () => {
    assert.equal(drinkIn("I don't drink coffee"), "None");
  });

  test("no drink mentioned, no match", () => {
    assert.equal(drinkIn("water is fine"), null);
  });
});

describe("extractFields", () => {
  test("a rich answer fills every field it pins", () => {
    const out = extractFields(
      "I found a flat in Koramangala. I'm vegetarian, filter coffee no sugar. I speak Hindi and English.",
      {}
    );
    assert.equal(out.home_area, "Koramangala");
    assert.equal(out.food_veg, "Veg only");
    assert.equal(out.food_drink, "Filter coffee");
    assert.equal(out.languages, joinedMulti(["English", "Hindi"]));
  });

  test("an already-answered field is never overwritten", () => {
    const answers: Answers = { home_area: "Indiranagar" };
    const out = extractFields("I'm staying in Koramangala with a friend", answers);
    assert.equal(out.home_area, undefined);
  });

  test("text that pins nothing returns empty", () => {
    assert.deepEqual(extractFields("just moved here, finding my feet", {}), {});
  });
});

/* --------------------------------------------------- the follow-up pass --- */

describe("followUpFor", () => {
  test("a stay with no area name asks exactly for the area", () => {
    const fu = followUpFor("about_you", "I'm staying at a PG near my office for now", {});
    assert.ok(fu);
    assert.equal(fu.gap, "home_area");
    assert.match(fu.prompt, /Whereabouts/);
  });

  test("no follow-up when the answer already named the area", () => {
    assert.equal(followUpFor("about_you", "I'm staying at a PG in Marathahalli", {}), null);
  });

  test("no follow-up when the stay question was never covered — the catalogue asks it", () => {
    const text = "I haven't found a place yet, still looking";
    assert.equal(coveredBy(text, "where_you_live"), false);
    assert.equal(followUpFor("about_you", text, {}), null);
  });

  test("no follow-up once extraction or an earlier answer filled the field", () => {
    assert.equal(followUpFor("about_you", "staying at a PG", { home_area: "HSR Layout" }), null);
  });

  test("food without a stance asks what they eat", () => {
    const fu = followUpFor("about_you", "I eat everything, I love trying new places", {});
    assert.ok(fu);
    assert.equal(fu.gap, "food_veg");
  });

  test("a drink without a style asks how they take it", () => {
    const fu = followUpFor("about_you", "coffee keeps me going", {});
    assert.ok(fu);
    assert.equal(fu.gap, "food_drink");
  });

  test("housing comes before food when both gaps are open", () => {
    const text = "I'm staying at a cousin's place for now, and I eat everything";
    const fu = followUpFor("about_you", text, {});
    assert.ok(fu);
    assert.equal(fu.gap, "home_area");
  });

  test("an empty answer owes nothing", () => {
    assert.equal(followUpFor("about_you", "   ", {}), null);
  });
});

/* -------------------------------------------------------- the notices --- */

describe("notedLines", () => {
  test("each filled field gets one plain line", () => {
    const lines = notedLines({ home_area: "Koramangala", food_veg: "Veg only" });
    assert.equal(lines.length, 2);
    assert.match(lines[0], /staying in Koramangala/);
  });

  test("nothing extracted, nothing to say", () => {
    assert.deepEqual(notedLines({}), []);
  });
});

/* ------------------------------------- the follow-up reply, end to end --- */

describe("the follow-up reply maps back to the field", () => {
  test("a one-word reply pins the area", () => {
    /* What saveFollowUp does: append to the answer, then extract. */
    const answer = "I'm staying at a PG near my office for now";
    const merged = `${answer} Koramangala`;
    const out = extractFields(merged, {});
    assert.equal(out.home_area, "Koramangala");
    /* And because the value now exists, the gap is closed: no second ask. */
    assert.equal(followUpFor("about_you", merged, { ...out }), null);
  });

  test("a food reply pins the eating preference", () => {
    const out = extractFields("veg only, and I cook North Indian at home", {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "North Indian"]));
  });

  test("a skip leaves the gap open but nothing invented", () => {
    const answers: Answers = {};
    assert.deepEqual(extractFields("", answers), {});
  });

  test("every extracted area is one Ally stores", () => {
    for (const area of areasIn("HSR Layout, Indiranagar, Jayanagar, Whitefield")) {
      assert.ok(AREAS.includes(area));
    }
  });

  test("multi fields use the multi separator, never a comma", () => {
    const out = extractFields("HSR Layout or Whitefield", {});
    assert.ok(out.home_area!.includes(MULTI_SEP));
    assert.ok(!out.home_area!.includes(","));
  });
});

/* ------------------------------------------ model output, made safe to store --- */

describe("sanitizeExtracted", () => {
  test("values that match a stored option are kept, others are dropped", () => {
    const raw = {
      home_area: ["Koramangala", "Narnia"],
      food_veg: ["Veg only", "I eat everything"],
      languages: ["Hindi", "Klingon"],
    };
    const out = sanitizeExtracted(raw, {});
    assert.equal(out.home_area, "Koramangala");
    assert.equal(out.food_veg, "Veg only");
    assert.equal(out.languages, "Hindi");
  });

  test("the model never overwrites a field the person already answered", () => {
    const out = sanitizeExtracted({ home_area: ["Whitefield"] }, { home_area: "Indiranagar" });
    assert.equal(out.home_area, undefined);
  });

  test("free text is stripped of markup and capped", () => {
    const out = sanitizeExtracted(
      { food_drink: "<script>chai</script> with `extra` **sugar** " + "x".repeat(200) },
      {}
    );
    assert.ok(out.food_drink!.length <= 120);
    assert.ok(!/[<>`*_]/.test(out.food_drink!));
    assert.match(out.food_drink!, /^scriptchai\/script with extra sugar x+$/);
  });

  test("garbage in, empty object out — never a crash, never a guess", () => {
    assert.deepEqual(sanitizeExtracted(null, {}), {});
    assert.deepEqual(sanitizeExtracted("hello", {}), {});
    assert.deepEqual(sanitizeExtracted({ home_area: "HSR Layout" }, {}), {});
    assert.deepEqual(sanitizeExtracted({ home_area: {}, food_veg: 3 }, {}), {});
  });

  test("multi fields join with the multi separator", () => {
    const out = sanitizeExtracted({ food_veg: ["Veg only", "Jain food"] }, {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "Jain food"]));
  });
});

/* ------------------------------------ screening the upcoming wired questions --- */

const UPCOMING: UpcomingQuestion[] = [
  { key: "has_place", prompt: "Have you found a place to stay yet?", mandatory: false },
  { key: "home_area", prompt: "What areas are you planning to stay at?", mandatory: false },
  { key: "about_you", prompt: "Tell us something about yourself", mandatory: true },
];

describe("validSkips", () => {
  test("a skip is honored only for a real, skippable upcoming question", () => {
    assert.deepEqual(validSkips(["has_place"], UPCOMING), ["has_place"]);
  });

  test("never a mandatory question — that is the PM's decision, not the model's", () => {
    assert.deepEqual(validSkips(["about_you", "home_area"], UPCOMING), ["home_area"]);
  });

  test("never a question that is not in the upcoming list", () => {
    assert.deepEqual(validSkips(["moved_from", "nonsense", "has_place"], UPCOMING), ["has_place"]);
  });

  test("duplicates collapse, garbage in is empty out", () => {
    assert.deepEqual(validSkips(["has_place", "has_place"], UPCOMING), ["has_place"]);
    assert.deepEqual(validSkips("has_place", UPCOMING), []);
    assert.deepEqual(validSkips(null, UPCOMING), []);
    assert.deepEqual(validSkips(undefined, UPCOMING), []);
  });
});
