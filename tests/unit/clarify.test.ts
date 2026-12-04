/* The onboarding clarifier after PM rule 2026-12-04 ("REMOVE DETERMINISTIC
 * LAYER DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE FLLOWED IN
 * ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE FOLLOWED IN
 * SUGGESTING NEXT OR LATER QUESTIONS"): the Mistral review is the only
 * reader of a free-text answer and the only suggester of follow-ups and
 * skips. What this suite pins:
 *   - no deterministic extractor or gate exists to be followed;
 *   - lib/coverage.ts is gone, so no keyword rule skips a question;
 *   - sanitizeExtracted is storage hygiene (option lists, caps, markup,
 *     never overwriting an answered field) and NOT a second reading;
 *   - validSkips is structural (in the upcoming list, never mandatory),
 *     with no deterministic coverage grounding;
 *   - notedLines still formats what the review pinned.
 *
 * Run: node --test tests/unit/clarify.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* The route source this suite pins wiring in (see the suite at the
   bottom): the frontend root, two levels above tests/unit. */
const ROOT_FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");

import { joinedMulti, type Answers } from "../../src/frontend/lib/onboarding.ts";
import * as clarify from "../../src/frontend/lib/clarify.ts";
import { notedLines, sanitizeExtracted, validSkips, type UpcomingQuestion } from "../../src/frontend/lib/clarify.ts";
import { getAreas, setAreaFetcherForTests } from "../../src/frontend/lib/areas.ts";

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the area names the model may pin are the ACTIVE city's
   RUNTIME list, warmed here the same way the app warms it. The merge
   keeps the continuity areas, which are real names. */
setAreaFetcherForTests(async () => []);
await getAreas();

/* -------------------------------------------- the deterministic layer is gone --- */

describe("no deterministic layer exists to be followed (PM rule 2026-12-04)", () => {
  test("no deterministic extractor or gate is exported any more", () => {
    const gone = [
      "extractFields", "mergeExtractions", "areasIn", "anchorIn", "eatingIn", "drinkIn",
      "maritalIn", "occupationIn", "genderIn", "openToMeetIn", "reasonIn", "movedWithIn",
      "professionIn", "passionIn", "nosIn", "nativePlaceIn", "followUpAskable", "reAsksAnswered",
    ];
    for (const name of gone) {
      assert.equal(
        (clarify as unknown as Record<string, unknown>)[name], undefined,
        `${name} must not exist: it would be a deterministic rule analysing customer input`,
      );
    }
  });

  test("the coverage module is deleted: no keyword rule skips a question", async () => {
    let loadable = true;
    try {
      await import("../../src/frontend/lib/coverage.ts");
    } catch {
      loadable = false;
    }
    assert.equal(loadable, false, "lib/coverage.ts must not exist (PM rule 2026-12-04)");
  });
});

/* -------------------------------------------------- sanitizeExtracted --- */

describe("sanitizeExtracted: storage hygiene, never a second reading", () => {
  test("a structured pick must be a value the city's own list holds", () => {
    const out = sanitizeExtracted({ home_area: ["Koramangala", "Narnia"] }, {});
    assert.equal(out.home_area, "Koramangala");
    assert.ok(!String(out.home_area ?? "").includes("Narnia"), "an invented area is dropped, never coerced");
  });

  test("an eating label outside the stored list is dropped", () => {
    const out = sanitizeExtracted({ food_veg: ["Veg only", "I eat everything"] }, {});
    assert.equal(out.food_veg, "Veg only");
  });

  test("a language outside the list is dropped; the kept ones join in order", () => {
    const out = sanitizeExtracted({ languages: ["Hindi", "Klingon", "Tamil"] }, {});
    assert.equal(out.languages, joinedMulti(["Hindi", "Tamil"]));
  });

  test("the model's reading stands: no own-words check re-judges it", () => {
    /* PM rule 2026-12-04: the old support gate (eatingIn/maritalIn on the
       answer text) is gone. The model read the answer; the sanitizer only
       checks the VALUE is one Ally stores. */
    const out = sanitizeExtracted(
      { marital_status: "Married", gender: "Woman", profession: "I work as a product manager" },
      {},
    );
    assert.equal(out.marital_status, "Married");
    assert.equal(out.gender, "Woman");
    assert.equal(out.profession, "I work as a product manager");
  });

  test("a label the questions never store is dropped", () => {
    const out = sanitizeExtracted({ marital_status: "It's complicated", gender: "Other" }, {});
    assert.equal(out.marital_status, undefined);
    assert.equal(out.gender, undefined);
  });

  test("free text is capped and stripped of markup", () => {
    const out = sanitizeExtracted({ passion: "<b>Trek**ing** and `reading`".repeat(20) }, {});
    assert.equal(out.passion?.length, 160);
    assert.ok(!/[<>*`]/.test(out.passion ?? ""), "no markup survives");
  });

  test("a field the person already answered is never overwritten", () => {
    const answers: Answers = { food_veg: "Veg only", languages: "Hindi" };
    const out = sanitizeExtracted({ food_veg: ["Non-veg, red meat too"], languages: ["Tamil"], food_drink: "Filter coffee" }, answers);
    assert.equal(out.food_veg, undefined, "the picked answer always wins");
    assert.equal(out.languages, undefined);
    assert.equal(out.food_drink, "Filter coffee", "an unanswered field still lands");
  });

  test("garbage in, empty out: nothing is coerced", () => {
    assert.deepEqual(sanitizeExtracted(null, {}), {});
    assert.deepEqual(sanitizeExtracted("nope", {}), {});
    assert.deepEqual(sanitizeExtracted({ home_area: "not-an-array" }, {}), {});
  });
});

/* -------------------------------------------------------- validSkips --- */

describe("validSkips: structural only, the review's judgement stands", () => {
  const upcoming: UpcomingQuestion[] = [
    { key: "weekends", prompt: "How do you like to spend a weekend?", mandatory: false },
    { key: "languages", prompt: "Which languages do you speak?", mandatory: false },
    { key: "name", prompt: "What should Ally call you?", mandatory: true },
  ];

  test("a named upcoming question is honored — no coverage grounding runs", () => {
    /* PM rule 2026-12-04: the old coveredBy(answer, key) gate is gone.
       The review said the question is already answered; that stands. */
    assert.deepEqual(validSkips(["weekends"], upcoming), ["weekends"]);
  });

  test("a mandatory question is never skipped", () => {
    assert.deepEqual(validSkips(["name"], upcoming), []);
  });

  test("a key not in the upcoming list is dropped, duplicates collapse", () => {
    assert.deepEqual(validSkips(["age_band", "weekends", "weekends"], upcoming), ["weekends"]);
  });

  test("garbage requests pin nothing", () => {
    assert.deepEqual(validSkips("weekends", upcoming), []);
    assert.deepEqual(validSkips(null, upcoming), []);
  });
});

/* ------------------------------------------------------- notedLines --- */

describe("notedLines: what the review pinned, in the person's words", () => {
  test("one area reads as staying there; several as considering them", () => {
    assert.deepEqual(notedLines({ home_area: "Koramangala" }), ["You're staying in Koramangala."]);
    assert.deepEqual(
      notedLines({ home_area: joinedMulti(["Koramangala", "HSR Layout"]) }),
      ["You're considering Koramangala, HSR Layout."],
    );
  });

  test("a drink label never sits under what you eat (PM report 2026-12-04)", () => {
    assert.deepEqual(
      notedLines({ food_veg: joinedMulti(["Tea lover", "Veg only"]) }),
      ["What you eat: Veg only."],
    );
    assert.deepEqual(notedLines({ food_veg: "Coffee lover" }), []);
  });

  test("the drink line reads the way the review screen does", () => {
    assert.deepEqual(notedLines({ food_drink: "Filter coffee" }), ["To drink, filter coffee."]);
    assert.deepEqual(notedLines({ food_drink: "None" }), ["To drink, you have no coffee or tea."]);
  });

  test("the whole-person fields each get their plain line", () => {
    const lines = notedLines({
      marital_status: "Married",
      profession: "I work as a content writer",
      native_place: "Lucknow, Uttar Pradesh",
    });
    assert.ok(lines.includes("You're married."));
    assert.ok(lines.some((l) => l.startsWith("You work as")));
    assert.ok(lines.includes("Your native place is Lucknow, Uttar Pradesh."));
  });
});
/* --------------------------------------- the review call is actually wired --- */

describe("the review call is wired (PM bug report 2026-12-04)", () => {
  /* PM bug report 2026-12-04, dev-server log, verbatim: "clarify: Mistral
     failed for question about_you - ReferenceError: areaNames is not
     defined; nothing was pinned, NO follow-up was asked and NO question
     was skipped (PM rule 2026-12-04: no deterministic layer during
     onboarding)". callMistral used POST's areaNames without receiving
     it, so EVERY review call threw and the whole session ran with no
     pinning and no skips - the reason the "already specified" screens
     kept appearing despite the taught rules. The route module is not
     importable here (the @/ alias, fetch, server-only env), so this
     pins the wiring in the source the same way prompts.test.ts pins
     the prompt files. */
  const route = readFileSync(
    join(ROOT_FRONTEND, "app", "api", "clarify", "route.ts"), "utf8"
  );

  test("callMistral receives the warm area list it uses", () => {
    /* The two uses inside the call (the areas list in the user message,
       the home_area enum in the schema) are only legal if the name is a
       parameter, not a hoped-for global. */
    assert.match(route, /callMistral\(\s*questionKey: string, prompt: string, answer: string, answers: Answers, upcoming: UpcomingQuestion\[\],\s*areaNames: string\[\]/);
    assert.match(route, /callMistral\(questionKey, prompt, answer, answers, body\.upcoming \?\? \[\], areaNames\)/);
    /* And the list exists before the call: POST warms the areas and
       builds the names, exactly once, before the review runs. */
    assert.match(route, /const areaNames = knownAreaNames\(\);/);
  });
});
