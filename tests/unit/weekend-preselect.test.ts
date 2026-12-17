/* PM rule 2026-12-09, verbatim: "User had provided answer in "tell
   me about yourself". Answer must be pre-populated" (screenshot:
   the How do you like to spend a weekend? question with an EMPTY
   text box).

   She described her weekends in Tell Me About Yourself; the AI
   review read the answer, but the schema still carried weekends as
   the same bare "- weekends: string" line that had failed the
   weekday screen, so the model could return null on a stated
   weekend and the weekend screen arrived with an empty box, asking
   her to type what she had already answered. The fix is the model's
   reading, not a deterministic rule on her words (PM rule
   2026-12-04): the live clarifier prompt (v31) gives weekends its
   own PREPOPULATE bullet inside the v30 free-text block - what she
   said about her weekends arrives in the box in her own words, and
   null only when the answer says nothing about weekends. The
   sanitize step already keeps the string (capped), and the screen's
   text box already shows the stored answer - what was missing was
   the value. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted, notedLines } from "../../src/frontend/lib/clarify.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v31 = readFileSync(join(ROOT, "onboarding-clarifier.v31.md"), "utf8");
const v30 = readFileSync(join(ROOT, "onboarding-clarifier.v30.md"), "utf8");
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt prepopulates the weekend screen (v31, PM rule 2026-12-09)", () => {
  test("v31 is live, and v30 stays unedited", () => {
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v31.includes("PREPOPULATE (v32"), "v31 must not have been edited in place");
    assert.ok(!v30.includes("PREPOPULATE (v31"), "v30 must not have been edited in place");
  });

  test("the PM instruction is quoted verbatim in the weekends bullet", () => {
    const body = stripComments(live);
    assert.match(body, /- weekends: string - her weekends, PREPOPULATED \(v31, PM\s+2026-12-09, verbatim: "User had provided answer in "tell me about\s+yourself"\. Answer must be pre-populated"\)/,
      "quoted verbatim, across the prompt's line wraps");
  });

  test("the bullet says a stated weekend arrives in the box, null only when the answer says nothing", () => {
    const body = stripComments(live);
    assert.match(body, /what she said about her weekends arrives in the\s+box instead of an empty one/);
    assert.match(body, /null only when the answer says\s+nothing about weekends/);
  });

  test("the v30 free-text block rule stays in place above it", () => {
    const body = stripComments(live);
    assert.match(body, /plain text box shows EXACTLY the string you return/);
    assert.match(body, /- weekdays: string - her typical weekday, PREPOPULATED/);
  });
});

describe("the sanitize step keeps the weekend, so the box prepopulates", () => {
  test("a stated weekend pins as her own words", () => {
    const out = sanitizeExtracted({ weekends: "I like baking and long walks by the lake" }, {});
    assert.equal(out.weekends, "I like baking and long walks by the lake");
  });

  test("a weekend reported on the same answer as a weekday pins each on its own topic", () => {
    const out = sanitizeExtracted(
      { weekdays: "I usually sleep a lot", weekends: "I like baking and long walks" }, {},
    );
    assert.equal(out.weekdays, "I usually sleep a lot");
    assert.equal(out.weekends, "I like baking and long walks");
  });

  test("nothing is invented when the answer said nothing about weekends", () => {
    const out = sanitizeExtracted({ weekends: null }, {});
    assert.equal(out.weekends, undefined);
  });

  test("an already-stored weekend is never overwritten", () => {
    const out = sanitizeExtracted(
      { weekends: "I like baking" }, { weekends: "her earlier answer" } as never,
    );
    assert.equal(out.weekends, undefined, "the review only fills gaps");
  });

  /* No noted line exists for weekends (the box itself carries the value),
     matching the weekday screen: nothing to read back there either. */
});

describe("the weekend screen's text box shows the stored answer", () => {
  test("the text input hydrates from the stored answer when the draft is empty", () => {
    assert.match(PAGE, /q\.type === "multi" \? multiNow\.join\(MULTI_SEP\) : draft !== "" \? draft : answers\[q\.key\] \?\? ""/);
  });

  test("the note says where the prefilled value came from", () => {
    assert.match(PAGE, /From what you told Ally earlier - change it, or add more\./);
  });
});
