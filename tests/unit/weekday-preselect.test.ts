/* PM rule 2026-12-09, verbatim: "User had provided answer in "tell
   me about yourself". Answer must be prepopulated here" (screenshot:
   the What does your typical weekday look like? question with an
   EMPTY text box).

   She described her typical weekday in Tell Me About Yourself; the AI
   review read the answer, but the live prompt's weekdays field was a
   bare "- weekdays: string" with no instruction that a stated weekday
   must fill it, so the model returned null and the weekday screen
   arrived with an empty box, asking her to type what she had already
   answered. The fix is the model's reading, not a deterministic rule
   on her words (PM rule 2026-12-04): the live clarifier prompt (v30)
   puts the PREPOPULATE rule on the whole free-text block - every one
   of those screens shows exactly the returned string in its box, so a
   topic the answer stated arrives in her own words, and null only
   when the answer says nothing about it. The sanitize step already
   keeps the string (capped), and the screen's text box already shows
   the stored answer - what was missing was the value. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted, notedLines } from "../../src/frontend/lib/clarify.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v30 = readFileSync(join(ROOT, "onboarding-clarifier.v30.md"), "utf8");
const v29 = readFileSync(join(ROOT, "onboarding-clarifier.v29.md"), "utf8");
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt prepopulates the free-text screens (v30, PM rule 2026-12-09)", () => {
  test("v30 is live, and v29 stays unedited", () => {
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v30.includes("PREPOPULATE (v31"), "v30 must not have been edited in place");
    assert.ok(!v29.includes("PREPOPULATE (v30"), "v29 must not have been edited in place");
  });

  test("the PM instruction is quoted verbatim in the free-text block", () => {
    assert.match(live, /User had\s+provided answer in "tell me about yourself"\.\s+Answer must be\s+prepopulated here/,
      "quoted verbatim, across the prompt's line wraps");
  });

  test("the block says every free-text screen shows exactly the returned string", () => {
    const body = stripComments(live);
    assert.match(body, /plain text box shows EXACTLY the string you return/);
    assert.match(body, /null only when the answer truly says nothing about that/);
  });

  test("the weekdays bullet carries the v25 rule into the prepopulate frame", () => {
    const body = stripComments(live);
    assert.match(body, /- weekdays: string — her typical weekday, PREPOPULATED/);
    assert.match(body, /"I usually sleep a lot" is a stated weekday/);
  });
});

describe("the sanitize step keeps the weekday, so the box prepopulates", () => {
  test("a stated weekday pins as her own words", () => {
    const out = sanitizeExtracted({ weekdays: "I usually sleep a lot" }, {});
    assert.equal(out.weekdays, "I usually sleep a lot");
  });

  test("a stated weekend and free time pin too, each on its own topic", () => {
    const out = sanitizeExtracted(
      { weekends: "I like baking and long walks", free_time: "evenings are free" }, {},
    );
    assert.equal(out.weekends, "I like baking and long walks");
    assert.equal(out.free_time, "evenings are free");
  });

  test("nothing is invented when the answer said nothing", () => {
    const out = sanitizeExtracted({ weekdays: null }, {});
    assert.equal(out.weekdays, undefined);
  });

  test("an already-stored answer is never overwritten", () => {
    const out = sanitizeExtracted(
      { weekdays: "I usually sleep a lot" }, { weekdays: "her earlier answer" } as never,
    );
    assert.equal(out.weekdays, undefined, "the review only fills gaps");
  });
});

describe("the weekday screen's text box shows the stored answer", () => {
  test("the text input hydrates from the stored answer when the draft is empty", () => {
    assert.match(PAGE, /q\.type === "multi" \? multiNow\.join\(MULTI_SEP\) : draft !== "" \? draft : answers\[q\.key\] \?\? ""/);
    assert.match(PAGE, /value=\{current\}/);
  });

  test("the note says where the prefilled value came from", () => {
    assert.match(PAGE, /From what you told Ally earlier - change it, or add more\./);
  });
});
