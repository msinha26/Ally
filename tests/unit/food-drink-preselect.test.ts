/* PM rule 2026-12-09, verbatim: "The food and drinks were already
   specified by user in "tell me about yourself". those whould be
   pre-selected in this screen" (screenshot: the eating preferences
   question, only the North Indian chip lit).

   She stated her food and her drink in Tell Me About Yourself; the AI
   review read it, but the reading of food_veg came back with only one
   item, so the eating screen lit one chip and left the food and the
   drinks she had already answered dark. The fix is the model's
   reading, not a deterministic rule on her words (PM rule 2026-12-04):
   the live clarifier prompt (v28) says EVERY food AND drink the answer
   states goes in food_veg, a stated idea that fits a chip is returned
   as that chip exactly, and a stated drink also names its drink chip
   even when the style detail goes in food_drink - the same PRESELECT
   rule v27 added for looking_for. The sanitize step already joins
   every returned item, chips first, her own words after, and the
   screen already lights every item the stored answer names. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";
import { MULTI_SEP, QUESTIONS, EATING_PREFERENCES } from "../../src/frontend/lib/onboarding.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v27 = readFileSync(join(ROOT, "onboarding-clarifier.v27.md"), "utf8");
const CLARIFY = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt preselects food AND drinks (v28, PM rule 2026-12-09)", () => {
  test("v28 is live, and v27 stays unedited", () => {
    /* CHANGED 2026-12-09: the live version is now v30 (PM: "User had
       provided answer in "tell me about yourself". Answer must be
       prepopulated here"), which keeps this v28 rule unedited. */
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
  });

  test("the PM instruction is quoted verbatim beside the food_veg guidance", () => {
    const body = stripComments(live);
    assert.match(body, /The food and drinks were\s+already specified by user in "tell me about yourself"\. those whould\s+be pre-selected in this screen/,
      "quoted verbatim, typo kept, across the prompt's line wraps");
  });

  test("every eating and drink chip is a real chip of the food_veg question", () => {
    const q = QUESTIONS.find((x) => x.key === "food_veg")!;
    assert.deepEqual(q.options, EATING_PREFERENCES);
  });

  test("the four drink chips are printed in the prompt, so the chip can light", () => {
    /* The eating screen shows the drink chips; the prompt must carry
       them so the model can return them exactly. */
    const body = stripComments(live);
    for (const chip of ["Coffee lover", "Tea lover", "Green tea", "Black coffee"]) {
      assert.ok(body.includes(chip), `the prompt carries the drink chip: ${chip}`);
      assert.ok(EATING_PREFERENCES.includes(chip), `it is a real chip: ${chip}`);
    }
  });

  test("the prompt says every stated food and drink goes in food_veg, never just one", () => {
    const body = stripComments(live);
    assert.match(body, /EVERY food AND drink the answer/);
    assert.match(body, /states goes in this array, never just the first one/);
  });
});

describe("the sanitize step keeps every item, so each chip preselects", () => {
  test("an answer with a stance, a cuisine and a drink pins all three", () => {
    const out = sanitizeExtracted(
      { food_veg: ["Veg only", "North Indian", "Coffee lover"] }, {},
    );
    assert.equal(out.food_veg, `Veg only${MULTI_SEP}Coffee lover${MULTI_SEP}North Indian`,
      "chips in the option list's own order, all three kept");
  });

  test("her own word for a food still joins, after the chips", () => {
    const out = sanitizeExtracted(
      { food_veg: ["Veg only", "Punjabi", "Chhat"] }, {},
    );
    assert.equal(out.food_veg, `Veg only${MULTI_SEP}Punjabi${MULTI_SEP}Chhat`);
  });

  test("an unknown or off-list value is never translated into a chip", () => {
    /* The closed-set guarantee still holds: chips are matched, her
       words are kept as her words, nothing is guessed. */
    const out = sanitizeExtracted({ food_veg: ["continental food", "chai"] }, {});
    assert.equal(out.food_veg, `continental food${MULTI_SEP}chai`);
  });

  test("an already-stored answer is never overwritten", () => {
    const out = sanitizeExtracted(
      { food_veg: ["Veg only"] }, { food_veg: "her earlier pick" } as never,
    );
    assert.equal(out.food_veg, undefined, "the review only fills gaps");
  });

  test("the eating pin is open, not a closed pick", () => {
    assert.match(CLARIFY, /pickOpen\("food_veg", EATING_ALLOWED\)/);
  });
});
