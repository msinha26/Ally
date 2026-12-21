/* PM 2026-12-20, the six onboarding review rules, checked one by one.
 
   1. the AI reviews every question and answer
   2. it maps the answer to the right pre-configured onboarding question
   3. an answer given in "Tell me about yourself" is mapped the same way
   4. garbage, or a non-answer, means the question is asked again later
   5. an answered question is skipped later - EXCEPT the list questions
      (food, drinks, language and the like), where a few words in Tell Me
      About Yourself is not the whole answer
   6. a question that does come back is pre-populated with what they said */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { LIST_QUESTIONS, sanitizeExtracted, validSkips, verdictOf } from "../../src/frontend/lib/clarify.ts";
import { ABOUT_YOU_ORDER, questionByKey } from "../../src/frontend/lib/onboarding.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PROMPT = readFileSync(join(root, "lib", "prompts", CLARIFYER_PROMPT), "utf8");
const PAGE = readFileSync(join(root, "app", "onboarding", "page.tsx"), "utf8");

const upcoming = (...keys: string[]) =>
  keys.map((key) => ({ key, prompt: `p-${key}`, mandatory: !!questionByKey(key)?.mandatory }));

describe("5. a list question is never skipped, however briefly it was answered", () => {
  test("drinks is a list question", () => {
    /* "To drink, I'm more of a chai person" is ONE drink. They may also
       have coffee, green tea, nimbu paani - the PM's biryani rule applies
       to the glass as much as the plate (2026-12-20 names drinks
       explicitly). food_veg and languages were protected; food_drink was
       not, so a brief mention in Tell Me About Yourself skipped the
       drinks screen outright and there was nothing left to pre-select. */
    assert.ok(LIST_QUESTIONS.includes("food_drink"),
      "food_drink must be protected like food_veg and languages");
  });

  test("the review cannot skip any of them", () => {
    const asked = ["food_veg", "food_drink", "languages", "looking_for",
                   "meeting_people", "absolute_nos"];
    assert.deepEqual(validSkips(asked, upcoming(...asked)), [],
      "none of the list questions may be skipped");
  });

  test("but an ordinary question still can be", () => {
    assert.deepEqual(validSkips(["passion"], upcoming("passion")), ["passion"]);
  });

  test("the ones Tell Me About Yourself can answer briefly are all protected", () => {
    /* looking_for is NOT a starter in that round, so it cannot be
       part-answered there; the other four can, and those are the cases
       rule 5 is about. */
    for (const k of ["food_veg", "food_drink", "languages", "meeting_people", "absolute_nos"]) {
      assert.ok(ABOUT_YOU_ORDER.includes(k), `${k} is a Tell Me About Yourself starter`);
      assert.ok(LIST_QUESTIONS.includes(k), `${k} must therefore be protected from skipping`);
    }
  });
});

describe("4. garbage pins nothing and skips nothing, so the question comes back", () => {
  for (const verdict of ["vague", "silent"]) {
    test(`a ${verdict} verdict extracts nothing`, () => {
      const out = sanitizeExtracted(
        { verdict, passion: "painting", occupation: "teacher" },
        {} as never,
        "I love painting in my free time",
      );
      assert.deepEqual(out, {}, "a non-answer must not pin an answer it did not give");
    });
  }

  test("a complete answer still pins", () => {
    /* The third argument is the answer being read: a claim about what the
       person DOES has to be grounded in their own words. */
    const out = sanitizeExtracted(
      /* The fields sit at the top level of the reply, beside the verdict. */
      { verdict: "complete", passion: "painting" },
      {} as never,
      "I love painting in my free time",
    );
    assert.equal(out.passion, "painting");
  });

  test("the verdict is read from the reply, not guessed", () => {
    assert.equal(verdictOf({ verdict: "vague" }), "vague");
    assert.equal(verdictOf({ verdict: "complete" }), "complete");
    assert.equal(verdictOf({}), null);
    assert.equal(verdictOf("nonsense"), null);
  });

  test("the prompt tells the model to judge the answer, not just read it", () => {
    assert.match(PROMPT, /verdict/i);
    for (const v of ["complete", "partial", "vague", "silent"]) {
      assert.ok(new RegExp(`"${v}"`).test(PROMPT), `the prompt must define the ${v} verdict`);
    }
  });
});

describe("2 and 3. the answer is mapped to a pre-configured question", () => {
  test("the prompt publishes the mapping, including the one aliased field", () => {
    assert.match(PROMPT, /profession/, "the documented alias profession -> occupation");
    assert.match(PROMPT, /interest_places/);
  });

  test("a field the flow does not have is dropped, never invented", () => {
    const out = sanitizeExtracted(
      { verdict: "complete", not_a_question: "x", passion: "painting" } as never,
      {} as never,
      "I love painting in my free time",
    );
    assert.equal("not_a_question" in out, false, "only real question keys survive");
    assert.equal(out.passion, "painting");
  });

  test("the alias is translated rather than dropped on the floor", () => {
    assert.deepEqual(validSkips(["profession"], upcoming("occupation")), ["occupation"]);
  });
});

describe("1. which answers actually reach the review", () => {
  test("free text is reviewed", () => {
    assert.match(PAGE, /q\.type === "long" \|\| q\.type === "text"/,
      "the gate on the clarify call");
  });
});

describe("1. every answer worth reading is read (PM 2026-12-20)", () => {
  /* The CLARIFY gate specifically - the abusive-language check a few
     lines above shares the `stored !== null &&` prefix. */
  const gate = /if \(stored !== null && q\.key !== "name"[\s\S]*?\) \{/.exec(PAGE)?.[0] ?? "";

  test("chips and choices now reach the review, with free text", () => {
    /* Until 2026-12-20 the gate was long + text only: "Chips, choice and
       dropdown answers are picks, not prose: the model has nothing to
       interpret" (2026-12-03). True of EXTRACTING a value - the pick is
       already structured - but not of what else the review does with it:
       a pick never contributed to pinning other fields or to skipping a
       later question. */
    assert.ok(gate, "the clarify gate must be findable");
    for (const t of ["long", "text"]) {
      assert.ok(gate.includes(`"${t}"`), `${t} answers must reach the review`);
    }
    assert.match(gate, /\|\| picks\)/, "and picks, defined just above as multi or choice");
    assert.match(PAGE, /const picks = q\.type === "multi" \|\| q\.type === "choice";/);
  });

  test("the name still never reaches a model call", () => {
    /* Identity, not preference - a privacy rule, not a cost one. */
    assert.match(gate, /q\.key !== "name"/);
  });

  test("place, money and tag answers stay out", () => {
    const reviewed = `${gate} ${/const picks = .*/.exec(PAGE)?.[0] ?? ""}`;
    for (const t of ["place", "money", "tags"]) {
      assert.ok(!reviewed.includes(`"${t}"`), `${t} answers must not be sent`);
    }
  });

  test("a pick is never called a non-answer", () => {
    /* They chose from the options Ally offered. A "vague" verdict on that
       would hold the screen and tell them their valid choice did not
       answer the question. */
    assert.match(PAGE, /const picks = q\.type === "multi" \|\| q\.type === "choice";/);
    assert.match(PAGE, /!picks && \(r\.verdict === "vague" \|\| r\.verdict === "silent"\)/);
  });

  test("a pick never takes a follow-up, because the reply would corrupt it", () => {
    /* saveFollowUp appends the reply to the SAME field:
         nextAnswers[entry.key] = `${nextAnswers[entry.key] ?? ""} ${reply}`
       On a chip answer that turns "Veg only | South Indian" into
       "Veg only | South Indian ...prose", breaking the MULTI_SEP value
       every later screen reads. */
    assert.match(PAGE, /if \(!picks && r\.followUp\) \{/);
    assert.match(PAGE, /nextAnswers\[entry\.key\] = `\$\{nextAnswers\[entry\.key\] \?\? ""\} \$\{reply\}`/,
      "the append that makes a follow-up unsafe on a structured value");
  });

  test("what a pick DOES contribute: pinned fields and skips", () => {
    const block = /const r = await clarifyAnswer\(q\.key[\s\S]*?applySkips\(r\.skip, nextSkipped, nextAnswers\);/
      .exec(PAGE)?.[0] ?? "";
    assert.ok(block, "the review block must be findable");
    assert.match(block, /Object\.assign\(nextAnswers, r\.extracted\)/, "it still pins");
    assert.match(block, /applySkips\(r\.skip, nextSkipped, nextAnswers\)/, "and still skips");
  });
});
