/* PM report 2026-12-21, with the screenshot: "What are you passionate
   about? What do you do for fun?" asked on its own screen, with an
   empty box, to somebody who had already answered it in Tell Me About
   Yourself.

     "Troubleshoot why this question was prompted to user again even
      though user had answered it in 'Tell me about yourself'?"

   THE TWO STARTERS COLLIDE IN ENGLISH:

     free_time : "A free evening for me is "
     passion   : "In MY FREE TIME I'm into "

   Reading only the words, the answer under the passion starter belongs
   to free_time - which is a fair reading of the sentence and the wrong
   field. Measured against the live model on the reported user's own
   blob, before the fix:

     passion        -> null
     skip_questions -> [... "free_time" ...], no "passion"

   So passion was never pinned and never skipped, and its question came
   back; free_time's did not, though they had not answered it.

   The fix hands the model the app's OWN table - every starter and the
   field it fills - generated from ABOUT_YOU_CHIPS so the screen's
   wording and the list can never drift. That is not a deterministic
   read of the person's words (PM rule 2026-12-04): it tells the reader
   what the form it is reading actually is. Measured after, on the same
   blob: "passion" in skip_questions on every run.

   It also states where a SPOKEN answer lands - on the rows beneath the
   starter rather than after its dots - which nothing had ever told it.

   Run: node --test tests/unit/clarify-starter-mapping.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aboutYouChipsInOrder, questionByKey } from "../../src/frontend/lib/onboarding.ts";

const ROUTE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "clarify", "route.ts"), "utf8");

describe("the collision that caused it is real, and still there in the wording", () => {
  test("both starters say 'free'", () => {
    const seed = (k: string) => aboutYouChipsInOrder().find((c) => c.key === k)!.seed;
    assert.match(seed("free_time"), /free evening/i);
    assert.match(seed("passion"), /free time/i);
  });

  test("which is why the mapping is published rather than left to the words", () => {
    assert.match(ROUTE, /never from how the sentence "\s*\n?\s*\+ "sounds/,
      "the instruction has to say not to read it from the sentence");
  });
});

describe("the app's own table is sent with the blob", () => {
  test("it is generated from ABOUT_YOU_CHIPS, so it cannot drift from the screen", () => {
    assert.match(ROUTE, /aboutYouChipsInOrder\(\)\s*\n?\s*\.map\(\(c\) => `  "\$\{c\.seed\.trim\(\)\}\.\.\." -> \$\{c\.key\}`\)/);
  });

  test("and only for the guided question - no other answer has starters", () => {
    assert.match(ROUTE, /\(questionKey === "about_you"\s*\n?\s*\?/);
  });

  test("every guided starter has a field, so the table is complete", () => {
    for (const c of aboutYouChipsInOrder()) {
      assert.ok(c.key && c.seed.trim() !== "", `${c.key} has no starter`);
      /* Each one is a real question key, or a field the profile stores. */
      /* Two starters fill a PROFILE FIELD rather than a wired question
         (native_place_likes and housing have no screen of their own). */
      assert.ok(questionByKey(c.key) !== undefined
        || ["native_place_likes", "housing"].includes(c.key),
        `${c.key} maps to neither a question nor a known field`);
    }
  });
});

describe("and it says where a SPOKEN answer lands", () => {
  test("the same line when typed, the rows beneath when spoken", () => {
    assert.match(ROUTE, /on the same line after the three "\s*\n?\s*\+ "dots when they TYPED it, or on the line \(or lines\) underneath "\s*\n?\s*\+ "when they SPOKE it/);
  });

  test("which matches what the mic actually does", () => {
    const page = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    assert.match(page, /setDraft\(\(d\) => \(d\.trim\(\) \? `\$\{d\.trim\(\)\}\\n\$\{text\}` : text\)\);/,
      "the transcript is appended as a row of its own - the table must describe that");
  });
});

describe("the already-answered rule it feeds is unchanged", () => {
  test("a stored answer still removes its question", () => {
    const onboarding = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboarding.ts"), "utf8");
    assert.match(onboarding, /return inFlow\.filter\(\(x\) => !pairedAway\.has\(x\.key\) && !answered\.has\(x\.key\)\);/);
  });

  test("passion is an ordinary question - nothing exempts it", () => {
    const q = questionByKey("passion")!;
    assert.ok(!q.mandatory, "a mandatory question is exempt from the skip, and would re-ask forever");
  });
});
