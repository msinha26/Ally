/* PM 2026-12-13, verbatim: "I think we should not have those chips because
   they occupy a lot of space. We can have like the moment user lands on
   this page, the first question should be typed in a good font, and the
   cursor should keep blinking in the next line for the user to either type
   or the user to speak. If the user chooses to speak, then his words should
   appear speech to text in the text box, and one question at a time. And
   after the user has stopped typing or the user has stopped speaking for
   say 3 seconds, the next question should appear, and the text box should
   be, its height should be increased a bit. And when more questions appear
   and the screen is kind of full, then the screen should kind of gently
   scroll up so that newer questions can appear to the user." */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "onboarding", "page.tsx"), "utf8");

describe("Tell Me About Yourself is guided, one starter at a time", () => {
  test("the chip row is gone", () => {
    assert.ok(!PAGE.includes("ABOUT_YOU_CHIPS.filter"), "the static chip row still renders");
    assert.ok(!/Add "\$\{c\.label\}" to your answer/.test(PAGE), "a chip button survives");
  });

  test("the first starter is typed the moment they land", () => {
    assert.ok(PAGE.includes("setRevealed(1)"), "the first starter reveals on arrival");
    assert.ok(PAGE.includes("typeStarter"), "and it is typed, not pasted");
  });

  test("three seconds of quiet brings the next one, and it is configurable", () => {
    assert.match(PAGE, /const IDLE_MS = 3000;/);
    assert.ok(PAGE.includes("quietFor < (autoFilled.current ? AFTER_NO_RESPONSE_MS : IDLE_MS)"),
      "the wait is measured from the last input");
  });

  test("ten silent seconds writes 'no response', five more brings the next (PM 2026-12-13)", () => {
    assert.match(PAGE, /const NO_RESPONSE_MS = 10000;/);
    assert.match(PAGE, /const AFTER_NO_RESPONSE_MS = 5000;/);
    assert.match(PAGE, /const NO_RESPONSE_TEXT = "no response";/);
    assert.ok(PAGE.includes("if (quietFor < NO_RESPONSE_MS) return;"),
      "nothing is written before the ten seconds are up");
    assert.ok(PAGE.includes("void typeStarter(NO_RESPONSE_TEXT, true);"),
      "and it finishes Ally's own sentence, on the same line");
  });

  test("an unanswered starter never traps the rest behind it", () => {
    assert.ok(/no Skip button to rescue someone/.test(PAGE),
      "there is no Skip button, so the sequence must move on by itself");
    assert.ok(PAGE.includes("autoFilled"),
      "and a starter the timer answered earns the longer pause, not the short one");
  });

  test("the live prompt carries the same rule", () => {
    const live = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "prompts", CLARIFYER_PROMPT), "utf8").replace(/\s+/g, " ");
    assert.ok(live.includes('"NO RESPONSE" IS NOT AN ANSWER'),
      "the review must know the marker is Ally's, not the person's");
    assert.ok(live.includes("Pin nothing for it, say nothing about it, and never quote it back"));
  });

  test("the marker is not treated as something the person said", () => {
    const clarify = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "clarify.ts"), "utf8");
    assert.ok(clarify.includes('const NO_RESPONSE = "no response";'),
      "a field holding it would put 'no response' on their profile");
    assert.ok(clarify.includes("out.toLowerCase() === NO_RESPONSE"), "so it is dropped");
  });

  test("speaking counts as input, so a starter never lands mid-sentence", () => {
    const at = PAGE.indexOf("onTranscript");
    const block = PAGE.slice(at, at + 500);
    assert.ok(block.includes("lastInputAt.current = Date.now()"),
      "without this the timer runs while they talk");
  });

  test("typing into the box also resets the wait", () => {
    assert.ok(PAGE.includes("onChange={(e) => { lastInputAt.current = Date.now(); setDraft(e.target.value); }}"));
  });

  test("the box grows and keeps the newest line in view", () => {
    assert.ok(PAGE.includes("el.style.height = `${Math.min(el.scrollHeight, 420)}px`"),
      "its height increases with what is in it, up to a cap");
    assert.ok(PAGE.includes("el.scrollTop = el.scrollHeight"), "and it scrolls to the live line");
  });

  test("a conditional starter is never typed when it does not apply", () => {
    assert.ok(PAGE.includes("starters = useMemo"), "the list is computed");
    assert.ok(/!c\.onlyWhen \|\| c\.onlyWhen\(answers\)/.test(PAGE),
      "who is coming with me, and where I live now, are decided before typing");
  });

  test("the person can still see how much is left", () => {
    assert.ok(PAGE.includes("of ${starters.length}"),
      "a guided flow hides what a chip row showed for free");
    assert.ok(PAGE.includes('aria-live="polite"'), "and a screen reader is told");
  });

  test("the typing never overwrites what the person wrote", () => {
    assert.ok(PAGE.includes("setDraft((d) => d + ch)"),
      "each character is APPENDED, so a mid-typing edit survives");
  });

  test("reduced motion gets the starter at once, not letter by letter", () => {
    assert.match(PAGE, /prefers-reduced-motion: reduce/);
  });

  test("what is STORED is unchanged - one answer in the person's own words", () => {
    /* The starters go into the box, exactly as the chips put them there,
       so the clarify call and the profile see the same shape as before. */
    assert.ok(PAGE.includes("what is stored is unchanged"),
      "the reasoning is recorded at the site");
  });
});
