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
    /* CHANGED 2026-12-10, deliberately. These two asserted the collapse
       into "other" on the premise named here at the time - "the database
       enum has four codes" - and that premise was the defect: four codes
       for six chips left these two reachable by no answer at all, so the
       clarifier returned null and the screen preselected nothing. The
       enum now carries one code per chip (types.ts, persist.ts, the
       clarify schema and supabase-schema.sql all widened together), so
       each of these keeps its own answer. */
    assert.equal(
      sanitizeExtracted({ moved_reason: "I'm a homemaker, not working right now" }, {}).moved_reason,
      "homemaker",
      "homemaking is its own code now, and lights its own chip");
    assert.equal(
      sanitizeExtracted({ moved_reason: "I'm here on a staycation or travelling" }, {}).moved_reason,
      "staycation");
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

/* PM report 2026-12-10, on the "Which of these best describes you?" screen
   with nothing selected, verbatim: "The user had already answered this
   question using speech to text in the tell me about yourself. That answer
   should have been that option should have been selected here."

   THE ROOT CAUSE, and it is not the chain the 2026-12-09 pass repaired:
   the screen offers SIX chips and the clarifier enum defined FOUR codes.
   "I'm here on a staycation or travelling" and "I'm a homemaker, not
   working right now" had no code at all, so a person who said either one
   left the model with no honest value to return - and, exactly as the
   app's own rule requires, it returned null rather than guessing, which
   preselects NOTHING. Confirmed against the live model on 2026-12-10:
   "I am here on a long staycation travelling around for a few months" and
   "I am not working at the moment I look after the house and family" both
   came back moved_reason: null, while the four covered reasons all pinned.

   The test above walked codes to chips, which is why this was invisible:
   every code did light a real chip. These walk CHIPS TO CODES, the
   direction that catches a chip no answer can ever reach. */
describe("every chip on the screen can be preselected (PM report 2026-12-10)", () => {
  /* close_other added 2026-12-14, for a boyfriend's, a parent's or an
     uncle's move - the chip list and this list must stay the same
     length, which is what the round-trip test below enforces. */
  /* freelance and medical added 2026-12-14 with the PM's full
     taxonomy: both led to a question about WHERE that could not be
     asked, because neither had a code and "other" asks nothing. */
  /* job_search added 2026-12-21: moving TO LOOK for work is not moving
     for a job, and the difference is whether Ally goes on to demand an
     office address (PM: "though he said he is looking for a job"). */
  const CODES = ["job", "job_search", "transfer", "close_other", "study", "staycation",
                 "freelance", "medical", "homemaker", "other"];

  test("every chip is reachable from some code", () => {
    const unreachable = CHIPS.filter(
      (chip) => !CODES.some((code) =>
        storedAsOption("moved_reason", sanitizeExtracted({ moved_reason: code }, {}).moved_reason ?? "") === chip));
    assert.deepEqual(unreachable, [],
      "a chip no code reaches is a chip that can never come back selected");
  });

  test("the two chips the PM's report names pin and light their own chip", () => {
    assert.equal(sanitizeExtracted({ moved_reason: "staycation" }, {}).moved_reason, "staycation");
    assert.equal(storedAsOption("moved_reason", "staycation"),
      "I'm here on a staycation or travelling");
    assert.equal(sanitizeExtracted({ moved_reason: "homemaker" }, {}).moved_reason, "homemaker");
    assert.equal(storedAsOption("moved_reason", "homemaker"),
      "I'm a homemaker, not working right now");
  });

  test("code and chip are a round trip, so neither list can drift from the other", () => {
    for (const chip of CHIPS) {
      const code = sanitizeExtracted({ moved_reason: chip }, {}).moved_reason;
      assert.ok(code, `the chip sentence "${chip}" must pin a code`);
      assert.equal(storedAsOption("moved_reason", code!), chip,
        `"${chip}" must round-trip through its code`);
    }
  });

  test("the clarifier enum offers the model exactly these codes", () => {
    const route = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "app", "api", "clarify", "route.ts"), "utf8");
    const block = route.slice(route.indexOf("moved_reason: {"));
    const enumLine = block.slice(0, block.indexOf("}"));
    for (const code of CODES)
      assert.ok(enumLine.includes(`"${code}"`),
        `the model cannot return ${code} unless the enum offers it`);
  });

  test("the enum's description no longer contradicts the chip it maps to", () => {
    const route = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "app", "api", "clarify", "route.ts"), "utf8");
    const block = route.slice(route.indexOf("moved_reason: {"), route.indexOf("moved_with: {"));
    /* It used to read "'other' anything else including a spouse's or
       family's move" while MOVED_REASON_CHIP maps transfer - not other -
       to the spouse's-job chip, so the description steered the model at
       the wrong chip. */
    assert.ok(!/other'? anything else including a spouse/.test(block),
      "the description must not send a spouse's move to 'other'");
  });
});
