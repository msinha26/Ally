/* PM rule 2026-12-09, verbatim: "user had answered tis question too in
   "tell me about yourself". The answer MUST be preselected" (screenshot:
   the Which of these best describes you? question, no chip selected).

   The preselect chain has existed since 2026-12-08 (preselect.test.ts):
   the review pins a CODE, storedAsOption maps the code to its chip, the
   screen lights the chip. The gap: the live prompt asks for the code,
   and the model sometimes answers with the chip's whole sentence -
   which sanitize silently dropped, and a dropped pin preselects
   NOTHING. Both forms are accepted now, translated through the app's
   own closed set; nothing outside it is ever guessed. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";
import { QUESTIONS, storedAsOption } from "../../src/frontend/lib/onboarding.ts";

const CLARIFY = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");
const stripped = CLARIFY.replace(/\/\*[\s\S]*?\*\//g, "");

const CHIPS = QUESTIONS.find((q) => q.key === "moved_reason")!.options!;

describe("a move reason she already gave comes back selected (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted at the changed site", () => {
    assert.ok(CLARIFY.includes("The answer MUST be preselected"),
      "quoted beside the sanitize branch");
    assert.ok(!stripped.includes("The answer MUST be preselected"),
      "the quote lives in comments, and comments never render");
  });

  test("the four CODES still pin, exactly as before", () => {
    assert.equal(sanitizeExtracted({ moved_reason: "job" }, {}).moved_reason, "job");
    assert.equal(sanitizeExtracted({ moved_reason: "transfer" }, {}).moved_reason, "transfer");
    assert.equal(sanitizeExtracted({ moved_reason: "study" }, {}).moved_reason, "study");
    assert.equal(sanitizeExtracted({ moved_reason: "other" }, {}).moved_reason, "other");
  });

  test("THE FIX: a chip sentence pins too, as its code", () => {
    /* The prompt asks for the code; the model sometimes answers with the
       chip sentence anyway. Dropping it is what left the PM's screen with
       nothing selected. */
    assert.equal(
      sanitizeExtracted({ moved_reason: "I moved for my spouse's job" }, {}).moved_reason,
      "transfer",
      "the spouse's-job sentence is the transfer code");
    assert.equal(
      sanitizeExtracted({ moved_reason: "I moved for a job" }, {}).moved_reason,
      "job");
    assert.equal(
      sanitizeExtracted({ moved_reason: "I moved for my studies" }, {}).moved_reason,
      "study");
    assert.equal(
      sanitizeExtracted({ moved_reason: "Something else" }, {}).moved_reason,
      "other");
    assert.equal(
      sanitizeExtracted({ moved_reason: "I'm a homemaker, not working right now" }, {}).moved_reason,
      "other",
      "the database enum has four codes; homemaking is the other code");
    assert.equal(
      sanitizeExtracted({ moved_reason: "I'm here on a staycation or travelling" }, {}).moved_reason,
      "other");
  });

  test("the pinned code lights its chip through the existing chain", () => {
    /* The screen's own preselect mechanics (pinned in preselect.test.ts):
       a stored code maps to its chip through storedAsOption. */
    for (const code of ["job", "transfer", "study", "other"] as const) {
      const chip = storedAsOption("moved_reason", code);
      assert.ok(CHIPS.includes(chip), `${code} lights a real chip: ${chip}`);
    }
    assert.equal(
      storedAsOption("moved_reason", "transfer"),
      "I moved for my spouse's job",
      "the PM's own case: the spouse's move lights the spouse's-job chip");
  });

  test("nothing outside the closed set is coerced, and a gap is never overwritten", () => {
    assert.equal(sanitizeExtracted({ moved_reason: "just visiting" }, {}).moved_reason, undefined,
      "a phrase that is not a code or a chip is dropped, never guessed");
    assert.equal(sanitizeExtracted({ moved_reason: "transfer" }, { moved_reason: "study" } as never).moved_reason,
      undefined, "an already-stored answer is never overwritten");
  });
});
