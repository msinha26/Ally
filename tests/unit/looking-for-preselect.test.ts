/* PM rule 2026-12-09, verbatim: "THIS ANSWER WAS ALREADY PROVIDED BY
   USER. IT SHOULD BE PRESELECTED IN THE SCREEN" (screenshot: the What
   are you looking for from Ally? question, the Help me set up - house,
   wifi, the basics chip).

   She said in Tell Me About Yourself what she needs help with; the AI
   review read it, but its reading of looking_for was kept as only her
   own words, so the theme chip never lit up and she had to pick what
   she had already said. The fix is the model's reading, not a
   deterministic rule on her words (PM rule 2026-12-04): the live
   clarifier prompt (v27) asks it to ECHO the question's four theme
   sentences verbatim when a stated need fits one, and the sanitize
   step joins those echoes against the theme list so they land first
   and preselect the chip - her own words for needs that fit no theme
   follow as custom chips, exactly as before. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";
import { LOOKING_FOR_THEMES, MULTI_SEP, QUESTIONS } from "../../src/frontend/lib/onboarding.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const live = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const v26 = readFileSync(join(ROOT, "onboarding-clarifier.v26.md"), "utf8");
const CLARIFY = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");
const ONB = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboarding.ts"), "utf8");

describe("the live clarifier prompt echoes the themes (v27, PM rule 2026-12-09)", () => {
  test("v27 is live, and v26 stays unedited", () => {
    /* CHANGED 2026-12-09: the live version is now v28 (PM: "The food and
       drinks were already specified by user in "tell me about
       yourself". those whould be pre-selected in this screen"), which
       keeps this v27 rule unedited. CHANGED again 2026-12-09: the
       live version is now v30 (PM: "User had provided answer in
       "tell me about yourself". Answer must be prepopulated here"),
       which keeps this v27 rule unedited too. */
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    assert.ok(!v26.includes("THEME ECHOES"), "v26 must not have been edited in place");
  });

  test("the PM instruction is quoted in the prompt", () => {
    assert.ok(live.includes("THIS ANSWER WAS ALREADY PROVIDED BY USER"),
      "the rule is quoted beside the looking_for guidance");
  });

  test("the four theme sentences are printed verbatim, so the echo can be exact", () => {
    /* A paraphrased theme joins nothing: the chip lights only on the
       exact string, so the prompt must carry the sentence itself. */
    for (const theme of LOOKING_FOR_THEMES) {
      assert.ok(live.includes(theme), `the prompt carries the theme verbatim: ${theme}`);
    }
  });

  test("the four themes in the prompt are the question's own chips", () => {
    const q = QUESTIONS.find((x) => x.key === "looking_for")!;
    const chips = q.optionsFor!({});
    for (const theme of LOOKING_FOR_THEMES) {
      assert.ok(chips.includes(theme), `the echoed sentence is a real chip: ${theme}`);
    }
  });
});

describe("the sanitize step joins the echoes so the chip preselects", () => {
  test("the theme list is allowed for looking_for, themes first", () => {
    assert.match(CLARIFY, /pickOpen\("looking_for", LOOKING_FOR_THEMES\)/);
  });

  /* The theme sentences were rewritten on 2026-12-21 to what Ally can
     actually do (PM: "Ally does not help in getting job or singing a
     song etc"). The echo mechanism is unchanged; only the sentences are. */
  test("a theme echo lands first and preselects the chip", () => {
    const out = sanitizeExtracted(
      { looking_for: ["Point me to places to live"] }, {},
    );
    assert.equal(out.looking_for, "Point me to places to live");
  });

  test("her own words for needs that fit no theme still join, after the themes", () => {
    const out = sanitizeExtracted(
      { looking_for: ["a badminton group", "Point me to places to live"] }, {},
    );
    assert.equal(
      out.looking_for,
      `Point me to places to live${MULTI_SEP}a badminton group`,
      "themes first, her words after",
    );
  });

  test("no theme is invented when she stated none", () => {
    const out = sanitizeExtracted({ looking_for: ["a badminton group"] }, {});
    assert.equal(out.looking_for, "a badminton group");
    const none = sanitizeExtracted({ looking_for: [] }, {});
    assert.equal(none.looking_for, undefined);
  });

  test("an already-stored answer is never overwritten", () => {
    const out = sanitizeExtracted(
      { looking_for: ["Help me know the places nearby"] },
      { looking_for: "her earlier pick" } as never,
    );
    assert.equal(out.looking_for, undefined, "the review only fills gaps");
  });
});

describe("the screen shows the preselection (the chip lights up)", () => {
  test("the multi answer hydrates the chips, so a stored theme is on at render", () => {
    /* storedMulti parses the stored answer and multiNow feeds the chip's
       chip-on state; both are pinned as the screen's own mechanics. */
    const PAGE = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    /* CHANGED 2026-12-14: the stored answer hydrates the chips whenever
       the working selection is still empty, rather than only while the
       `draft` sentinel is untouched - a stale sentinel was emptying a
       list question on arrival (PM: "USER HAD ANSWERED THIS QUESTION IN
       TELL ME ABOUT YOURSELF", with every language chip unpicked and
       the answer sitting in the session snapshot). What this pins is
       unchanged: a stored theme is ON at render. */
    assert.match(PAGE, /const multiNow = multi\.length > 0 \? multi : storedMulti;/);
    assert.match(PAGE, /multiNow\.includes\(o\) \? "chip chip-on" : "chip"/,
      "a chip the stored answer names renders as selected");
  });
});
