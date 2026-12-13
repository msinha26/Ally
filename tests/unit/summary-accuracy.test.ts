/* PM report 2026-12-13. The speech answer, verbatim in the relevant parts:
   "Like, I like chow mein noodles. My husband likes dosa. My kids like
   McDonald burgers." ... "I am neither a tea nor a coffee person. I prefer
   chocolate milk or sometimes I prefer cold matcha drink." ... "I speak
   Telugu, English. I can understand a bit of Tamil. I can understand a bit
   of Hindi also."

   What Ally noted back: "You eat chow mein noodles, dosa, McDonald burgers,
   Chocolate milk and Cold matcha drink. To drink, you have chocolate milk
   or sometimes cold matcha drink. You speak English, Hindi, Tamil and
   Telugu."

   Three errors in one screen, and all three are READING errors - the model
   had the words and drew the wrong conclusion - so the fix is the prompt,
   not the plumbing. v34 adds a rule for each. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLARIFYER_PROMPT, composeSystemPrompt } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const V34 = readFileSync(join(ROOT, "onboarding-clarifier.v34.md"), "utf8");
/* The prompt is hard-wrapped for reading, so a sentence that matters spans
   lines. Assertions about its CONTENT run on the unwrapped text; the ones
   about structure keep the original. */
const FLAT = V34.replace(/\s+/g, " ");
const V33 = readFileSync(join(ROOT, "onboarding-clarifier.v33.md"), "utf8");

describe("the summary says what the person said, and only about them", () => {
  test("v34 is live, and v33 stays unedited beside it (PRD 12.8)", () => {
    assert.equal(CLARIFYER_PROMPT, "onboarding-clarifier.v34.md");
    assert.ok(!V33.includes("WHOSE PREFERENCE IS IT"), "v33 was edited in place");
  });

  test("a taste belonging to the husband, the kids or the in-laws is not hers", () => {
    assert.match(V34, /WHOSE PREFERENCE IS IT/);
    for (const who of ["my husband", "my kids", "my in-laws"])
      assert.ok(FLAT.includes(who), `the prompt must name "${who}" as someone else`);
    assert.match(FLAT, /when you cannot tell whose it is, pin nothing/i);
  });

  test("the reported sentence is quoted, so the rule cannot be read as abstract", () => {
    assert.ok(FLAT.includes("My husband likes dosa. My kids like McDonald burgers."));
    assert.ok(FLAT.includes("Only the chow mein was hers."));
  });

  test("a drink is not a food, and never fills both fields", () => {
    assert.match(V34, /A DRINK IS NOT A FOOD/);
    assert.ok(FLAT.includes("A drink goes in food_drink and"),
      "the rule has to say where it DOES go");
    assert.ok(FLAT.includes("cold matcha"), "the reported case is named");
  });

  test("understanding a language is not speaking it", () => {
    assert.match(V34, /UNDERSTANDING A LANGUAGE IS NOT SPEAKING IT/);
    assert.ok(V34.includes("I understand\n   a bit of") || V34.includes("I understand"),
      "the phrasing she actually used is named");
    assert.match(FLAT, /Claiming a language someone does not speak is worse than missing one/);
  });

  test("the new rules sit in Instructions, where the model reads them", () => {
    const body = V34.slice(V34.indexOf("## Instructions"), V34.indexOf("## Constraints"));
    for (const rule of ["WHOSE PREFERENCE IS IT", "A DRINK IS NOT A FOOD",
                        "UNDERSTANDING A LANGUAGE IS NOT SPEAKING IT"])
      assert.ok(body.includes(rule), `${rule} is outside the Instructions section`);
  });

  test("the composed prompt still has every PRD 12.3 part", () => {
    const composed = composeSystemPrompt(CLARIFYER_PROMPT, [ROOT]);
    for (const part of ["Role", "Goal", "Instructions", "Constraints", "Guardrails", "Voice"])
      assert.ok(composed.includes(`## ${part}`), `missing part: ${part}`);
  });
});
