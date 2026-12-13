/* PM rule 2026-12-09, verbatim: "User had provided answer in
   "tell me about yourself". Answer must be prepopulated"
   (screenshot: the Anything you dislike and would never want Ally to
   suggest? question with an EMPTY tags box - the "malls, crowded
   bars, big events" text in it was only the placeholder).

   She named the things she dislikes and never wants suggested in
   Tell Me About Yourself; the AI review read the answer, but the
   schema still carried absolute_nos as a bare "array of things she
   said she never wants suggested ... empty if none stated" line with
   no prepopulate rule of its own, so the model could return an empty
   array on a stated dislike and the Anything you dislike screen
   arrived with an empty box, asking her to type what she had already
   answered. The fix is the model's reading, not a deterministic rule
   on her words (PM rule 2026-12-04): the live clarifier prompt (v33)
   gives absolute_nos its own PREPOPULATE rule, the same shape as the
   chip rules beside it - EVERY dislike the answer states goes in the
   array, in her own words, and empty only when the answer says
   nothing she dislikes. The sanitize step already keeps the array
   (each phrase capped), and the screen's tags box already shows the
   stored answer - what was missing was the value. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v32 = readFileSync(join(ROOT, "onboarding-clarifier.v32.md"), "utf8");
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the live clarifier prompt prepopulates the absolute nos screen (v33, PM rule 2026-12-09)", () => {
  test("v33 is live, and v32 stays unedited", () => {
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v32.includes("PREPOPULATE (v33"), "v32 must not have been edited in place");
  });

  test("the PM instruction is quoted verbatim in the absolute_nos rule", () => {
    const body = stripComments(live);
    assert.match(body, /PREPOPULATE \(v33, PM 2026-12-09, verbatim: "User had\s+provided answer in\s+"tell me about yourself"\. Answer must be prepopulated"\)/,
      "quoted verbatim, across the prompt's line wraps");
  });

  test("the rule says every stated dislike goes in the array, empty only when the answer says nothing she dislikes", () => {
    const body = stripComments(live);
    assert.match(body, /EVERY dislike\s+the answer states goes in this array, never just the first one/);
    assert.match(body, /empty only when the answer says nothing she dislikes/);
  });

  test("the v27 looking_for and v28 food_veg chip rules stay in place above it", () => {
    const body = stripComments(live);
    assert.match(body, /PRESELECT \(v28, PM 2026-12-09, verbatim: "The food and drinks were/);
    assert.match(body, /THEME ECHOES \(v27, PM 2026-12-09\)/);
  });
});

describe("the sanitize step keeps the dislikes, so the tags box prepopulates", () => {
  test("stated dislikes pin joined as her own words", () => {
    const out = sanitizeExtracted({ absolute_nos: ["malls", "crowded bars", "big ticketed events"] }, {});
    assert.equal(out.absolute_nos, "malls | crowded bars | big ticketed events");
  });

  test("an already-stored dislike list is never overwritten", () => {
    const out = sanitizeExtracted(
      { absolute_nos: ["malls"] }, { absolute_nos: "her earlier answer" } as never,
    );
    assert.equal(out.absolute_nos, undefined, "the review only fills gaps");
  });

  test("nothing is invented when the answer said nothing she dislikes", () => {
    const out = sanitizeExtracted({ absolute_nos: [] }, {});
    assert.equal(out.absolute_nos, undefined);
  });

  test("each phrase is capped and duplicates collapse", () => {
    const long = "x".repeat(200);
    const out = sanitizeExtracted({ absolute_nos: ["malls", "malls", long] }, {});
    assert.equal(out.absolute_nos, "malls | " + "x".repeat(60));
  });
});

describe("the absolute nos screen's tags box shows the stored answer", () => {
  test("the tags input hydrates from the stored answer when the draft is empty", () => {
    assert.match(PAGE, /q\.type === "multi" \? multiNow\.join\(MULTI_SEP\) : draft !== "" \? draft : answers\[q\.key\] \?\? ""/);
  });

  test("the note says where the prefilled value came from", () => {
    assert.match(PAGE, /From what you told Ally earlier - change it, or add more\./);
  });
});
