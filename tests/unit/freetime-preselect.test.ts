/* PM rule 2026-12-09, verbatim: "User had answered the question in
   "Tell me about yourself".. Answer must be pre-populated"
   (screenshot: the What would you do with a free evening? question
   with an EMPTY text box).

   She described what she does with a free evening in Tell Me About
   Yourself; the AI review read the answer, but the schema still
   carried free_time as the same bare "- free_time: string" line
   that had failed the weekday and weekend screens, so the model
   could return null on a stated free evening and the free evening
   screen arrived with an empty box, asking her to type what she
   had already answered. The fix is the model's reading, not a
   deterministic rule on her words (PM rule 2026-12-04): the live
   clarifier prompt (v32) gives free_time its own PREPOPULATE bullet
   inside the v30 free-text block - what she said she would do with a
   free evening arrives in the box in her own words, and null only
   when the answer says nothing about free time. An answer about
   weekends does not answer free_time, so each keeps its own topic.
   The sanitize step already keeps the string (capped), and the
   screen's text box already shows the stored answer - what was
   missing was the value. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v31 = readFileSync(join(ROOT, "onboarding-clarifier.v31.md"), "utf8");
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt prepopulates the free evening screen (v32, PM rule 2026-12-09)", () => {
  test("v32 is live, and v31 stays unedited", () => {
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v31.includes("PREPOPULATE (v32"), "v31 must not have been edited in place");
  });

  test("the PM instruction is quoted verbatim in the free_time bullet", () => {
    const body = stripComments(live);
    assert.match(body, /- free_time: string - her free evening, PREPOPULATED \(v32, PM\s+2026-12-09, verbatim: "User had answered the question in "Tell me\s+about yourself"\.\. Answer must be pre-populated"\)/,
      "quoted verbatim, across the prompt's line wraps, double period kept");
  });

  test("the bullet says a stated free evening arrives in the box, null only when the answer says nothing", () => {
    const body = stripComments(live);
    assert.match(body, /what she said she would do with a free evening\s+arrives in the box instead of an empty one/);
    assert.match(body, /null only when\s+the\s+answer says nothing about free time/);
  });

  test("the v30 free-text block rule and its weekday and weekend bullets stay in place above it", () => {
    const body = stripComments(live);
    assert.match(body, /plain text box shows EXACTLY the string you return/);
    assert.match(body, /- weekdays: string - her typical weekday, PREPOPULATED/);
    assert.match(body, /- weekends: string - her weekends, PREPOPULATED/);
  });

  test("an answer about weekends still does not answer free_time", () => {
    /* The sentence sits in the prompt's top history comment (the v32
       paragraph restates the older habit rule), which the block
       comment strip does not remove - so match the whole file. */
    assert.match(live, /An answer about\s+weekends does not answer free_time/);
  });
});

describe("the sanitize step keeps the free evening, so the box prepopulates", () => {
  test("a stated free evening pins as her own words", () => {
    const out = sanitizeExtracted({ free_time: "I would go for a long walk and read" }, {});
    assert.equal(out.free_time, "I would go for a long walk and read");
  });

  test("a free evening reported on the same answer as a weekend pins each on its own topic", () => {
    const out = sanitizeExtracted(
      { weekends: "I like baking", free_time: "I would catch up on my reading" }, {},
    );
    assert.equal(out.weekends, "I like baking");
    assert.equal(out.free_time, "I would catch up on my reading");
  });

  test("nothing is invented when the answer said nothing about free time", () => {
    const out = sanitizeExtracted({ free_time: null }, {});
    assert.equal(out.free_time, undefined);
  });

  test("an already-stored free evening is never overwritten", () => {
    const out = sanitizeExtracted(
      { free_time: "reading" }, { free_time: "her earlier answer" } as never,
    );
    assert.equal(out.free_time, undefined, "the review only fills gaps");
  });
});

describe("the free evening screen's text box shows the stored answer", () => {
  test("the text input hydrates from the stored answer when the draft is empty", () => {
    assert.match(PAGE, /q\.type === "multi" \? multiNow\.join\(MULTI_SEP\) : draft !== "" \? draft : answers\[q\.key\] \?\? ""/);
  });

  test("the note says where the prefilled value came from", () => {
    assert.match(PAGE, /From what you told Ally earlier - change it, or add more\./);
  });
});
