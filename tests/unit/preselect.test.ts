/* An answer already given must come back selected.
 *
 * PM 2026-12-08: "I am a home maker and I moved due to spouse's work must
 * have been pre selected since user already provided these responses in
 * 'tell me about yourself'", and the same for "Who are you planning to
 * move to the city with?"
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { storedAsOption, QUESTIONS } from "../../src/frontend/lib/onboarding.ts";

const ONB = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const optionsOf = (key: string) => QUESTIONS.find((q) => q.key === key)?.options ?? [];

describe("storedAsOption", () => {
  test("THE BUG: moved_reason stores a CODE that matches no chip", () => {
    /* The clarifier schema is a four-value union; the chips are whole
       sentences. "transfer" could never light one up. */
    const opts = optionsOf("moved_reason");
    assert.ok(!opts.includes("transfer"), "the raw code is not an option");
    assert.ok(opts.includes(storedAsOption("moved_reason", "transfer")), "but its chip is");
  });

  test("every code maps to a real chip, and the mapping is closed", () => {
    const opts = optionsOf("moved_reason");
    for (const code of ["job", "transfer", "study", "other"]) {
      assert.ok(opts.includes(storedAsOption("moved_reason", code)), code);
    }
  });

  test("a spouse's move is the spouse's-job chip, not the homemaker one", () => {
    assert.equal(storedAsOption("moved_reason", "transfer"), "I moved for my spouse's job");
  });

  test("free text is NOT guessed into a category", () => {
    /* Deciding that "my husband and two kids" means "With family" would
       be a deterministic read of her words (PM rule 2026-12-04). It is
       shown as her own chip instead. */
    assert.equal(storedAsOption("moved_with", "my husband and two kids"), "my husband and two kids");
  });

  test("an unknown code is passed through, never coerced to a default", () => {
    assert.equal(storedAsOption("moved_reason", "something-new"), "something-new");
  });

  test("other questions are untouched", () => {
    assert.equal(storedAsOption("marital_status", "Married"), "Married");
  });
});

describe("the screen uses it", () => {
  test("the chip is picked by the translated value, not the raw one", () => {
    assert.match(ONB, /className=\{chosenOption === o \? "chip chip-on" : "chip"\}/);
    assert.match(ONB, /aria-pressed=\{chosenOption === o\}/);
  });

  test("a stored answer with no chip is shown as its own chip", () => {
    /* So "my husband and two kids" is visibly captured rather than the
       screen looking blank over an answer she already gave. */
    assert.match(ONB, /chosenOption && !options!\.includes\(chosenOption\) \? \[chosenOption\] : \[\]/);
  });

  test("the draft still wins while she is on the screen", () => {
    assert.match(ONB, /draft !== "" \? draft : storedAsOption\(q\.key, answers\[q\.key\] \?\? ""\)/);
  });
});

/* A pinned field answers its own question.
 *
 * PM 2026-12-08, the four "already provided in tell me about yourself"
 * reports. The pins and the skips are two separate outputs of ONE model
 * call, and nothing made them agree: the model could read "I am a
 * homemaker", pin profession, and not name occupation in skip_questions -
 * so the flow asked what she does, right after noting that she had said.
 */
describe("pins and skips cannot disagree", () => {
  const ROUTE = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "clarify", "route.ts"), "utf8");
  const CLARIFY = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");

  test("whatever was pinned is added to the skip list", () => {
    assert.match(ROUTE, /\.\.\.Object\.keys\(extracted\),/);
  });

  test("validSkips still has the last word", () => {
    /* So this can never skip a mandatory question, never skip one of the
       five LIST questions, and never name one that is not coming up. */
    const added = ROUTE.indexOf("...Object.keys(extracted)");
    const validated = ROUTE.indexOf("validSkips(");
    assert.ok(validated > -1 && validated < added, "the pins go INTO validSkips");
    /* PM 2026-12-18: a vague/silent (junk) answer skips nothing at all. */
    assert.match(ROUTE, /skip: nonAnswer\s*\?\s*\[\]/);
  });

  test("THE BIRYANI RULE SURVIVES: a list question pins but never skips", () => {
    /* food_veg is pinned from "I love chhat and dosa" and must still be
       ASKED, with those answers preselected - which is the other half of
       the PM's report: "Food preference which was already answered in
       'tell me about yourself' MUST BE PRESELECTED". */
    assert.match(CLARIFY, /!LIST_QUESTIONS\.includes\(q\.key\)/);
    const list = /LIST_QUESTIONS: readonly string\[\] = \[([\s\S]*?)\]/.exec(CLARIFY)![1];
    assert.match(list, /"food_veg"/);
  });

  test("the field-to-question alias is applied to pins too", () => {
    /* profession is a FIELD; occupation is the question. */
    assert.match(CLARIFY, /SKIP_ALIASES\[k\] \?\? k/);
  });
});
