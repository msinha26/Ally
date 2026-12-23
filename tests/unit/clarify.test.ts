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
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* The route source this suite pins wiring in (see the suite at the
   bottom): the frontend root, two levels above tests/unit. */
const ROOT_FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const COMPOSE_SRC = readFileSync(join(ROOT_FRONTEND, "lib/prompts/compose.ts"), "utf8");
const CURRENT_PROMPT = COMPOSE_SRC.match(/CLARIFYER_PROMPT = "([^"]+)"/)![1];

import { joinedMulti, screenFlow, type Answers } from "../../src/frontend/lib/onboarding.ts";
import * as clarify from "../../src/frontend/lib/clarify.ts";
import { LIST_QUESTIONS, notedLines, sanitizeExtracted, validSkips, verdictOf, type UpcomingQuestion } from "../../src/frontend/lib/clarify.ts";
import { getAreas, setAreaFetcherForTests, setContinuityForTests, setActiveCity } from "../../src/frontend/lib/areas.ts";

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the area names the model may pin are the ACTIVE city's
   RUNTIME list, warmed here the same way the app warms it. The merge
   keeps the continuity areas, which are real names. */
/* The continuity areas are no longer merged in by production code (PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION /
   AREA/ CITY"). This suite's fixture lives in those Bengaluru areas, so
   it installs them itself rather than inheriting them from the app. */
setContinuityForTests(fixtureAreas);
/* There is no default city any more, so the suite names its own. */
setActiveCity("city-blr");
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

  /* CHANGED 2026-12-07. This asserted that an off-list eating label is
     DROPPED, and that is exactly what the PM reported as a bug: "Previously
     mentioned eating habits - 'punjabi' is not preselected here". food_veg
     is an allowCustom question - its chips are starting points, and commit
     13bf0de already ruled that "anything typed joins the selection
     verbatim". Dropping the custom value left the screen with NOTHING
     preselected, so the person had to say it again.
     The closed lists (languages, the personality picks, the areas) still
     drop an off-list value - see the language case below - because the app
     depends on those. */
  test("an eating label outside the stored list is KEPT: the chips are starting points", () => {
    const out = sanitizeExtracted({ food_veg: ["Veg only", "Punjabi"] }, {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "Punjabi"]));
  });

  test("list members keep the list's order, and come before the custom ones", () => {
    const out = sanitizeExtracted({ food_veg: ["Punjabi", "Jain food", "Veg only"] }, {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "Jain food", "Punjabi"]));
  });

  test("a custom value is never duplicated against a list member it repeats", () => {
    const out = sanitizeExtracted({ food_veg: ["Veg only", "veg only"] }, {});
    assert.equal(out.food_veg, "Veg only");
  });

  test("markup characters are stripped from a custom value", () => {
    const out = sanitizeExtracted({ food_veg: ["Pun*jabi"] }, {});
    assert.equal(out.food_veg, "Punjabi");
  });

  test("a language off the list is KEPT, chips first, then their own words", () => {
    /* CHANGED 2026-12-14. This asserted that anything not among the twelve
       chips was dropped - and that rule is what threw away Rajasthani and
       Tulu from a person who speaks them, leaving her profile saying "You
       speak English and Hindi" (PM report). The screen's own help says
       "type anything else you speak - Ally keeps your words", so the chips
       were never the whole set, and a language someone speaks is not
       Ally's to delete because a list of twelve does not have it. */
    const out = sanitizeExtracted({ languages: ["Hindi", "Rajasthani", "Tamil"] }, {});
    assert.equal(out.languages, joinedMulti(["Hindi", "Tamil", "Rajasthani"]),
      "the chips keep their order, and what she typed follows them");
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
    /* CHANGED 2026-12-10. This used to assert gender "Other" was dropped as
       a label "the questions never store" - but the gender screen has
       always offered Other as one of its four chips, so dropping it was
       the defect the PM reported: a person it fits was asked again for
       what they had already said. A value that really is not a chip is
       still dropped, which is what this test is for. */
    const out = sanitizeExtracted({ marital_status: "It's complicated", gender: "Alien" }, {});
    assert.equal(out.marital_status, undefined);
    assert.equal(out.gender, undefined);
  });

  test("a chip the screen DOES offer is kept (gender Other, PM report 2026-12-10)", () => {
    assert.equal(sanitizeExtracted({ gender: "Other" }, {}).gender, "Other");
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

  test("a named upcoming question is honored - no coverage grounding runs", () => {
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
      ["You're considering Koramangala and HSR Layout."],
    );
  });

  test("a drink label never sits under what you eat (PM report 2026-12-04)", () => {
    assert.deepEqual(
      notedLines({ food_veg: joinedMulti(["Tea lover", "Veg only"]) }),
      ["You eat Veg only."],
    );
    assert.deepEqual(notedLines({ food_veg: "Coffee lover" }), []);
  });

  test("the drink line reads the way the review screen does", () => {
    assert.deepEqual(notedLines({ food_drink: "Filter coffee" }), ["To drink, you have filter coffee."]);
    assert.deepEqual(notedLines({ food_drink: "None" }), ["You don't drink coffee or tea."]);
  });

  test("the whole-person fields each get their plain line", () => {
    const lines = notedLines({
      marital_status: "Married",
      profession: "I work as a content writer",
      native_place: "Lucknow, Uttar Pradesh",
    });
    assert.ok(lines.includes("You're married."));
    /* Free text is QUOTED, not re-personed: "I work as..." stays theirs
       (PM 2026-12-07 - "housewife." used to print as a bare fragment). */
    assert.ok(lines.some((l) => l.startsWith("On what you do, you said")), lines.join(" | "));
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

/* ===========================================================================
   v17: a vague, garbage or partial answer (PM rule 2026-12-06, verbatim:
   "if user enters any vague answer or garbage anwer or anything which
   doesn't answer the question, AI must prompt the user to enter valid
   answer or additional (missing) answer in case of partial answer").

   Measured against the LIVE Mistral call on v16, before this change:
     "asdkjh asdkjh zzz" -> no follow-up at all; the person could advance
     "its ok fine"       -> follow_up repeated the question WORD FOR WORD,
                            and the non-answer was pinned as the weekends
                            VALUE, so her profile said her weekends were
                            "its ok fine"
     "I love biryani"    -> "What kind of biryani do you prefer?" (a
                            deep-dive into the one thing known) and
                            nothing pinned, so the re-shown screen would
                            have had nothing highlighted
   =========================================================================== */

describe("v17: a non-answer is never stored as the answer", () => {
  test("a vague verdict pins nothing, whatever the model put in the fields", () => {
    const out = sanitizeExtracted(
      { verdict: "vague", weekends: "its ok fine", food_veg: ["Veg only"], passion: "cooking" },
      {} as never,
    );
    assert.deepEqual(out, {}, "a vague answer must reach no field at all");
  });

  test("a silent verdict pins nothing either", () => {
    const out = sanitizeExtracted(
      { verdict: "silent", passion: "cooking", food_drink: "filter coffee" },
      {} as never,
    );
    assert.deepEqual(out, {});
  });

  test("a partial verdict still pins what WAS said - that is the whole point", () => {
    const out = sanitizeExtracted({ verdict: "partial", food_veg: ["North Indian"] }, {} as never);
    assert.equal(out.food_veg, "North Indian", "a partial answer pins so the re-show can highlight it");
  });

  test("a complete verdict pins as before", () => {
    const out = sanitizeExtracted({ verdict: "complete", passion: "cooking" }, {} as never);
    assert.equal(out.passion, "cooking");
  });

  test("a reply with no verdict field behaves exactly as before (nothing regresses)", () => {
    const out = sanitizeExtracted({ passion: "cooking" }, {} as never);
    assert.equal(out.passion, "cooking");
  });
});

describe("v17: verdictOf reads only the four allowed verdicts", () => {
  test("each verdict is read back", () => {
    for (const v of ["complete", "partial", "vague", "silent"] as const) {
      assert.equal(verdictOf({ verdict: v }), v);
    }
  });
  test("anything else is null, never trusted", () => {
    assert.equal(verdictOf({ verdict: "maybe" }), null);
    assert.equal(verdictOf({ verdict: 7 }), null);
    assert.equal(verdictOf({}), null);
    assert.equal(verdictOf(null), null);
    assert.equal(verdictOf("vague"), null);
  });
});

describe("a LIST question is never skipped, whatever the model says", () => {
  /* The biryani rule, enforced in code. A question that holds a list is
     never finished by naming one item: it must come back with what was
     said already highlighted, so the person can add more.

     This lives in validSkips, not only in the prompt, because three
     successive prompt versions failed to hold it. Told "I love Punjabi
     food", the live model kept naming food_veg in skip_questions - v21
     said it in instruction 2, in the PARTIAL definition, and in a
     dedicated note, and it was still skipped. It is a property of the
     QUESTION, like the mandatory check beside it, so code is the right
     place; no answer is read here. */
  const up = (key: string, mandatory = false) => ({ key, prompt: key, mandatory });

  test("every list question is refused, even when the model names it", () => {
    for (const key of LIST_QUESTIONS) {
      assert.deepEqual(validSkips([key], [up(key)]), [], `${key} must never be skipped`);
    }
  });

  test("a non-list question is still skippable", () => {
    assert.deepEqual(validSkips(["weekdays"], [up("weekdays")]), ["weekdays"]);
    assert.deepEqual(validSkips(["occupation"], [up("occupation")]), ["occupation"]);
  });

  test("the list questions are dropped and the rest kept, in one call", () => {
    const got = validSkips(
      ["food_veg", "weekdays", "languages", "moved_reason"],
      [up("food_veg"), up("weekdays"), up("languages"), up("moved_reason")],
    );
    assert.deepEqual(got, ["weekdays", "moved_reason"]);
  });

  test("a mandatory question is still refused too", () => {
    assert.deepEqual(validSkips(["weekdays"], [up("weekdays", true)]), []);
  });

  /* The five are exactly the multi-valued ones the PARTIAL rule names. */
  test("the list is the six multi-valued questions", () => {
    /* food_drink joined on PM 2026-12-20, which names DRINKS in the rule
       itself: "FOOD, DRINKS, OR LANGUAGE ETC WHERE USER CAN HAVE MULTIPLE
       ANSWERS AND HE MAY HAVE JUST ANSWERED IN FEW WORDS IN TELL ME ABOUT
       YOURSELF." It supersedes the 2026-12-18 decision that a stated drink
       skips the drink screen - see the test below. */
    assert.deepEqual([...LIST_QUESTIONS].sort(),
      ["absolute_nos", "food_drink", "food_veg", "languages", "looking_for", "meeting_people"]);
  });
});

test("v51: 'parents will join later' in Tell Me About Yourself answers moved_with and is never asked again (PM 2026-12-18)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /JOINING LATER" IS AN ANSWER/, "the rule exists");
  assert.match(prompt, /"Family joining later"/, "the exact option is named");
  assert.match(prompt, /my parents\s+will join me later/i, "her phrasing is covered");
  assert.match(prompt, /skip_questions: \["moved_reason", "moved_with"\]/, "worked example skips moved_with");
  assert.match(prompt, /moved_with: string - WHO is coming with her; when it matches one of\s+the four options, the EXACT option string/);
  /* the flow itself: a skip on moved_with removes the question */
  const flow = screenFlow({ moved_with: "Family joining later" } as never, { moved_with: true });
  assert.ok(!flow.some((q) => q.key === "moved_with"), "the who's-coming question is not asked again");
});

test("v52: saying 'I am single' in Tell Me About Yourself pins marital_status and is never asked again (PM 2026-12-18)", () => {
  const compose = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  assert.match(compose, /CLARIFYER_PROMPT = "onboarding-clarifier\.v\d+\.md"/);
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /SAYING THE STATUS IN HER OWN WORDS IS AN ANSWER/);
  assert.match(prompt, /"I am single"/, "her phrasing is covered");
  assert.match(prompt, /marital_status: "Single"/, "pins Single");
  assert.match(prompt, /skip_questions:\s*\["marital_status", "native_place", "moved_reason"\]/, "worked example skips it");
  assert.match(prompt, /single but committed/);
  const flow = screenFlow({ marital_status: "Single" } as never, { marital_status: true });
  assert.ok(!flow.some((q) => q.key === "marital_status"), "Single or married? is not asked again");
});

test("a stored answer is never asked again - native_place, marital_status, moved_with all drop out of the flow (PM 2026-12-18)", () => {
  const withNative = screenFlow({ native_place: "Pune, Maharashtra" } as never, {});
  assert.ok(!withNative.some((q) => q.key === "native_place"), "native place not asked when stored");
  const withMarital = screenFlow({ marital_status: "Single" } as never, {});
  assert.ok(!withMarital.some((q) => q.key === "marital_status"));
  const withMoved = screenFlow({ moved_with: "Family joining later" } as never, {});
  assert.ok(!withMoved.some((q) => q.key === "moved_with"));
  /* list questions still return, so more can be added - with the pin showing */
  const withLangs = screenFlow({ languages: "Hindi | English" } as never, {});
  assert.ok(withLangs.some((q) => q.key === "languages"), "languages screen still comes, preselected");
  /* about_you is exempt (it is the first screen, not an answer to a wired question) */
  const withAbout = screenFlow({ about_you: "blob" } as never, {});
  assert.ok(withAbout.some((q) => q.key === "about_you"), "the Tell Me About Yourself screen is not suppressed");
});

test("v56: stated food pins food_veg and the eating screen preselects those chips (PM 2026-12-18)", () => {
  const compose = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  assert.match(compose, /CLARIFYER_PROMPT = "onboarding-clarifier\.v\d+\.md"/);
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /FOOD STATED LIGHTS THE FOOD CHIPS/);
  assert.match(prompt, /food_veg: \["Veg only", "South Indian"\]/, "worked example pins the chips");
  assert.match(prompt, /Do NOT name food_veg in skip_questions/, "list questions pin, never skip");
  /* the screen itself: a stored food_veg lights the chips via storedMulti -> multiNow */
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.match(page, /const storedMulti = q\.type === "multi"[\s\S]*?answers\[q\.key\] \?\? ""\)\.split\(MULTI_SEP\)/);
  assert.match(page, /const multiNow = multi\.length > 0 \? multi : storedMulti;/);
  /* list questions stay in the flow even when pinned, so the chips show */
  const flow = screenFlow({ food_veg: "Veg only | South Indian" } as never, {});
  assert.ok(flow.some((q) => q.key === "food_veg"), "the eating screen still comes, with the pins showing");
});

test("a stated drink fills food_drink and the drink box never arrives empty; the question now RETURNS pre-filled (PM 2026-12-18, superseded 2026-12-20)", () => {
  const compose = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  assert.match(compose, /CLARIFYER_PROMPT = "onboarding-clarifier\.v\d+\.md"/);
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /A DRINK STATED FILLS THE DRINK BOX/);
  assert.match(prompt, /food_drink: "filter coffee, black"/, "worked example pins the drink verbatim");
  assert.match(prompt, /Never null when the\s+answer states a drink/);
  /* the schema no longer narrows the field to coffee/tea */
  const route = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  assert.match(route, /PREPOPULATED \(PM 2026-12-18[\s\S]*?ANY drink[\s\S]*?'fresh juice', 'plain water'/);
  assert.ok(!/description: "How they take their coffee or tea, in their words\. Null if not said\."/.test(route),
    "the coffee-or-tea-only description that made the model return null is gone");
  /* code: a pinned drink stores verbatim and the question COMES BACK with
     it showing. PM 2026-12-18 had it skipped; PM 2026-12-20 names drinks
     among the questions where "USER CAN HAVE MULTIPLE ANSWERS AND HE MAY
     HAVE JUST ANSWERED IN FEW WORDS IN TELL ME ABOUT YOURSELF" - one
     sentence of seventeen is not the whole answer, and skipping it left
     nothing for the pre-selection to show. */
  const flow = screenFlow({ food_drink: "filter coffee, black" } as never, {});
  assert.ok(flow.some((q) => q.key === "food_drink"),
    "the drink screen returns, pre-filled, so more can be added");
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.match(page, /draft !== "" \? draft : answers\[q\.key\] \?\? ""/, "the box pre-fills from the stored answer");
});

test("v56: a stated weekday fills the weekday box and skips the question (PM 2026-12-18)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /A WEEKDAY STATED FILLS THE WEEKDAY BOX/);
  assert.match(prompt, /weekdays: "mostly meetings and gym in the evening"/);
  const flow = screenFlow({ weekdays: "mostly meetings and gym" } as never, {});
  assert.ok(!flow.some((q) => q.key === "weekdays"), "weekday question not re-asked once stored");
});

test("AUDIT (PM 2026-12-18): skip/re-ask decisions are AI-only - no phrase or keyword matching anywhere in the decision path", () => {
  /* 1. The about_you blob is reviewed against EVERY remaining wired question */
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.match(page, /const upcoming: UpcomingQuestion\[\] = applicable\s*\.slice\(index \+ 1\)/,
    "the review receives every later wired question, and about_you is the first screen so that is all of them");
  /* 2. validSkips is structural only: model's named keys, alias-mapped, filtered to upcoming non-mandatory non-list - no text matching */
  const vsk = clarify.validSkips(["native_place", "occupation", "made_up_key"], [
    { key: "native_place", prompt: "p", mandatory: false },
    { key: "occupation", prompt: "p", mandatory: false },
    { key: "city", prompt: "p", mandatory: true },
    { key: "languages", prompt: "p", mandatory: false },
  ]);
  assert.deepEqual(vsk.sort(), ["native_place", "occupation"], "keys only; mandatory and list questions can never be skipped; unknown keys dropped");
  /* 3. the pin->skip merge is key-based, not text-based */
  const route = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  assert.match(route, /\.\.\.Object\.keys\(extracted\),/, "pinned field KEYS join the skip list - structural, not a read of the answer text");
  /* 4. screenFlow's stored-answer drop is a property of the stored answer */
  const ob = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/onboarding.ts"), "utf8");
  assert.match(ob, /typeof v === "string" && v\.trim\(\) !== ""/, "stored-answer check is on the stored field, never on the person's words");
  /* 5. the prompt makes the model review every question (instruction 7) */
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /Review EVERY one of\s+them against the answer/, "the model must evaluate each upcoming question against the answer");
});

test("v57: a described personality lights the exact personality chips on the meeting_people screen (PM 2026-12-18)", () => {
  const compose = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  assert.match(compose, /CLARIFYER_PROMPT = "onboarding-clarifier\.v\d+\.md"/);
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /A PERSONALITY DESCRIBED LIGHTS THE PERSONALITY CHIPS/);
  assert.match(prompt, /EXACT chip string/, "chips join on the exact string");
  assert.match(prompt, /Never paraphrase a chip/);
  assert.match(prompt, /Do NOT name meeting_people in\s+skip_questions/, "list question: pin, never skip");
  /* extraction joins the model's chips on PERSONALITY_TYPES and the screen preselects from the stored pin */
  const flow = screenFlow({ meeting_people: "The planner - I like knowing what's next" } as never, {});
  assert.ok(flow.some((q) => q.key === "meeting_people"), "personality screen still comes, with the pin showing");
});

test("v58: the model judges meaning, not phrases - examples are illustrations, and every upcoming question is evaluated (PM 2026-12-18)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /JUDGE THE MEANING, NEVER PATTERN-MATCH THE PHRASE/);
  assert.match(prompt, /ILLUSTRATIONS of the judgement,\s+not a checklist of phrases to\s+match/);
  assert.match(prompt, /recognise the meaning,\s+do not wait for/);
  assert.match(prompt, /Decide for EVERY upcoming question/);
  assert.match(prompt, /never invent/);
  /* and the code still has no deterministic skip layer: validSkips only validates the model's keys */
  const vsk = clarify.validSkips(["weekdays"], [{ key: "weekdays", prompt: "p", mandatory: false }]);
  assert.deepEqual(vsk, ["weekdays"]);
});

test("v59: the model maps a described personality semantically onto the seven existing chips (PM 2026-12-18)", () => {
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", CURRENT_PROMPT), "utf8");
  assert.match(prompt, /MAP THE PERSONALITY TO THE CHIPS THAT EXIST/);
  assert.match(prompt, /INTELLIGENTLY map what she is like onto the personality chips/);
  for (const chip of ["Quiet and reserved", "Slow to warm up", "Easygoing and balanced", "Social and outgoing", "The planner", "The spontaneous one", "The helper"])
    assert.ok(prompt.includes(chip), `chip listed: ${chip}`);
  assert.match(prompt, /I keep to myself" maps to chip 1/);
  assert.match(prompt, /one chip per dimension/);
  assert.match(prompt, /EXACT chip string so the screen preselects it/);
});

test("PM 2026-12-18: a junk/spoken non-answer (verdict vague or silent) pins nothing and skips nothing - the wired question is re-asked after Next", () => {
  const route = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  assert.match(route, /const nonAnswer = \(verdictOf\(raw\) === "vague" \|\| verdictOf\(raw\) === "silent"\) && !contradicted;/);
  assert.match(route, /extracted: nonAnswer \? \{\} : extracted,/);
  assert.match(route, /skip: nonAnswer\s*\? \[\]/);
  /* and the flow: with nothing pinned and nothing skipped, the question stays */
  const flow = screenFlow({ about_you: "1. ...\nXYZ\n2. ...\nABC" } as never, {});
  assert.ok(flow.some((q) => q.key === "weekdays"), "a junk answer does not remove the weekday question");
  assert.ok(flow.some((q) => q.key === "native_place"), "nor the native-place question");
});
