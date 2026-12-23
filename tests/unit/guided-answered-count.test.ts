/* PM report 2026-12-21, with two screenshots: the caption read "About
   you · sentence 16 of 16", every sentence had an answer under it, and

     "Milestone must progress when user responds to questions. Even
      after user answered all the question / sentence starters,
      milestone is stuck at 1/16 and the next button remains disabled.
      Next should be enabled when all questions are answered"
     "WHEN USER CHOOSES -- SPEAK INSTEAD TO ANSWER THE QUESTIONS."

   TWO TESTS HAD DRIFTED APART, and the comment above the counter still
   claimed they were "the same test".

     the ten-second sequence: is there anything after the starter?
                              (`!written.endsWith(seed)`)
     the milestone/Next:      is there anything after the three dots
                              ON THE STARTER'S OWN LINE

   A TYPED answer satisfies both - the caret sits after the dots. A
   SPOKEN one satisfies only the first: the transcript is appended as a
   row of its own, and deliberately so (PM 2026-12-10, "if the user adds
   or speaks anything new using the mic again, those texts will be added
   below"). So the sentences kept coming, all sixteen of them, while the
   milestone counted none of the answers and Next stayed grey.

   One function now, read the way a person reads the box: a sentence is
   answered when there are words after its dots OR on the rows beneath
   it, before the next numbered sentence begins.

   Run: node --test tests/unit/guided-answered-count.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guidedAnsweredCount } from "../../src/frontend/lib/onboarding.ts";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

/** The shape the mic actually produces: starter, then the transcript on
 *  its own row (setDraft appends "\n" + text). */
const spokenRound = (n: number) =>
  Array.from({ length: n }, (_, i) => `${i + 1}. Sentence ${i + 1} ...\nI spoke this answer.`).join("\n\n");

describe("THE REPORTED CASE: spoken answers count", () => {
  test("sixteen spoken answers are sixteen, not one", () => {
    assert.equal(guidedAnsweredCount(spokenRound(16)), 16);
  });

  test("the live shape from the screenshot - a blank line between blocks", () => {
    const text = [
      "1. I moved or will move to Bengaluru because ...",
      "I came here to look for work.",
      "",
      "2. Coming with me (the people accompanying me) are ...",
      "No one at the moment.",
      "",
      "3. What I like most about Hamirpur and Mandi is ...",
    ].join("\n");
    assert.equal(guidedAnsweredCount(text), 2, "two answered, the third still waiting");
  });

  test("a transcript spread over several rows is still ONE answer", () => {
    const text = "1. A ...\nfirst burst\nsecond burst\nthird burst\n2. B ...";
    assert.equal(guidedAnsweredCount(text), 1);
  });
});

describe("and typing counts exactly as it always did", () => {
  test("answers on the starter's own line", () => {
    assert.equal(guidedAnsweredCount(
      "1. A ...typed here\n2. B ...and here\n3. C ..."), 2);
  });

  test("a round that mixes the two", () => {
    assert.equal(guidedAnsweredCount(
      "1. A ...typed\n2. B ...\nspoken\n3. C ..."), 2);
  });
});

describe("what is NOT an answer", () => {
  test("a starter with nothing under it", () => {
    assert.equal(guidedAnsweredCount("1. A ...\n2. B ...\n3. C ..."), 0);
  });

  test("blank and whitespace-only rows", () => {
    assert.equal(guidedAnsweredCount("1. A ...\n\n   \n2. B ...\nyes"), 1);
  });

  test("an empty box", () => {
    assert.equal(guidedAnsweredCount(""), 0);
    assert.equal(guidedAnsweredCount("\n\n"), 0);
  });

  test("text that is not under any starter at all", () => {
    assert.equal(guidedAnsweredCount("just some words with no sentence above them"), 0);
  });
});

describe("the screen reads it from one place", () => {
  test("the milestone and Next both come from this function", () => {
    assert.match(PAGE, /const guidedAnswered = guided\s*\n?\s*\? guidedAnsweredCount\(draft \|\| answers\[q\.key\] \|\| ""\)/);
    assert.ok(!/l\.slice\(at \+ 3\)\.trim\(\) !== ""/.test(PAGE),
      "the same-line test is gone - it was the whole defect");
  });

  test("Next is still gated on every sentence being answered", () => {
    assert.match(PAGE, /&& guidedAnswered >= starters\.length;/);
  });

  test("and the milestone bar measures the same thing the caption does", () => {
    assert.match(PAGE, /Math\.round\(\(guidedAnswered \/ starters\.length\) \* 100\)/);
  });
});
