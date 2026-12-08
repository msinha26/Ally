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
