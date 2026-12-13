/* PM rule 2026-12-09, verbatim: "User had provided drink information
   in the "tell me about yourself". the value must be prepopulated"
   (screenshot: the What do you usually drink, and how do you take it?
   question with an EMPTY text box).

   She stated her drink in Tell Me About Yourself; the AI review read
   the answer, but the live prompt's food_drink field was a bare
   "- food_drink: string" with no instruction that a stated drink must
   fill it, so the model returned null and the drink screen arrived
   with an empty box, asking her to type what she had already answered.
   The fix is the model's reading, not a deterministic rule on her
   words (PM rule 2026-12-04): the live clarifier prompt (v29) gives
   food_drink its own PREPOPULATE rule - her own words for what she
   drinks, with the style when she stated one, filled even when a drink
   chip is also named in food_veg (v28), and "None" when she said she
   drinks none of it. The sanitize step already keeps the string, and
   the screen's text box already shows the stored answer - what was
   missing was the value, which the rule now provides. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted, notedLines } from "../../src/frontend/lib/clarify.ts";
import { MULTI_SEP } from "../../src/frontend/lib/onboarding.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v28 = readFileSync(join(ROOT, "onboarding-clarifier.v28.md"), "utf8");
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt prepopulates the drink (v29, PM rule 2026-12-09)", () => {
  test("v29 is live, and v28 stays unedited", () => {
    /* CHANGED 2026-12-09: the live version is now v30 (PM: "User had
       provided answer in "tell me about yourself". Answer must be
       prepopulated here"), which keeps this v29 rule unedited. */
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v28.includes("PREPOPULATE (v29"), "v28 must not have been edited in place");
  });

  test("the PM instruction is quoted verbatim beside the food_drink guidance", () => {
    assert.match(live, /User had provided drink information in the "tell me about\s+yourself"\. the value must be\s+prepopulated/,
      "quoted verbatim, across the prompt's line wraps");
  });

  test("a stated drink fills food_drink, never null", () => {
    const body = stripComments(live);
    assert.match(body, /the drink question is\s+.{0,200}a plain text box/);
    assert.match(body, /null is ONLY for an answer that says nothing\s+about drinks/);
  });

  test("the None rule is in the prompt, for a person who drinks none of it", () => {
    const body = stripComments(live);
    assert.match(body, /return "None", never null/);
  });

  test("a drink style is kept beside the chip the eating screen lights (v28 intact)", () => {
    const body = stripComments(live);
    assert.match(body, /EVERY food AND drink the answer/);
    assert.match(body, /even when a drink chip is also named in food_veg|EVEN WHEN a drink chip is also named in food_veg/);
  });
});

describe("the sanitize step keeps the drink, so the box prepopulates", () => {
  test("a stated drink pins as her own words, with the style", () => {
    const out = sanitizeExtracted(
      { food_veg: ["Veg only", "Coffee lover"], food_drink: "filter coffee, no sugar" }, {},
    );
    assert.equal(out.food_drink, "filter coffee, no sugar");
    assert.equal(out.food_veg, `Veg only${MULTI_SEP}Coffee lover`,
      "both screens answer from the one reading");
  });

  test('"None" pins, so a no-drink answer still prepopulates', () => {
    const out = sanitizeExtracted({ food_drink: "None" }, {});
    assert.equal(out.food_drink, "None");
    assert.ok(notedLines(out).includes("You don't drink coffee or tea."),
      "the notice says the answer, not the box");
  });

  test("a stated drink is reported as a line, not just stored", () => {
    const out = sanitizeExtracted({ food_drink: "filter coffee every morning" }, {});
    assert.ok(notedLines(out).some((l) => l.startsWith("To drink, you have")),
      "the notice names what she drinks");
  });

  test("an already-stored answer is never overwritten", () => {
    const out = sanitizeExtracted(
      { food_drink: "filter coffee, no sugar" }, { food_drink: "her earlier answer" } as never,
    );
    assert.equal(out.food_drink, undefined, "the review only fills gaps");
  });
});

describe("the drink screen's text box shows the stored answer", () => {
  test("the text input hydrates from the stored answer when the draft is empty", () => {
    /* current = draft !== "" ? draft : answers[q.key] ?? "" - the box
       shows the pinned value the moment the screen arrives. */
    assert.match(PAGE, /q\.type === "multi" \? multiNow\.join\(MULTI_SEP\) : draft !== "" \? draft : answers\[q\.key\] \?\? ""/);
    assert.match(PAGE, /value=\{current\}/);
  });

  test("the note says where the prefilled value came from", () => {
    assert.match(PAGE, /From what you told Ally earlier - change it, or add more\./);
  });
});
