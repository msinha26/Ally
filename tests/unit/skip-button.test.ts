/* PM rule 2026-12-09, verbatim: "SKIP button MUST NEVER BE SHOWN FOR ANY
   QUESTION" (screenshot: the "Have you found a long term place to stay
   yet?" question, a Skip button sitting between Back and Next).

   The Skip button is removed from BOTH cards that had one: the main
   question row (Back / Skip / Next becomes Back / Next) and the AI
   review's follow-up card (Skip / Next becomes a single Next). The
   skip machinery underneath is untouched - commit(null) and
   saveFollowUp(null) still hold their non-answers, and the AI review
   still removes questions it says were already answered (both silently,
   PM rules 2026-12-03 and 2026-12-04) - but no screen offers a button
   called Skip any more.

   THE PERSON IS NEVER TRAPPED: an optional question is passed by
   pressing Next with the box empty (the same commit(null) Skip ran),
   and the follow-up card's Next saves the reply when there is one and
   moves on when there is not. A mandatory question keeps its disabled
   Next until it is answered, exactly as before. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"),
  "utf8",
);

/* Quoted PM prose must never trip a pin, so comments are stripped first. */
const stripped = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");

describe("no Skip button on any question (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted at both changed sites", () => {
    /* The quote wraps across comment lines, so it is counted by its
       unbroken opening fragment. */
    const hits = (PAGE.match(/SKIP button MUST NEVER BE/g) ?? []).length;
    assert.ok(hits >= 3,
      "the rule is quoted at the follow-up card, the main question row, and the empty-answer rule");
    assert.ok(!stripped.includes("SKIP button MUST NEVER BE SHOWN"),
      "the quote lives in comments, and comments never render");
  });

  test("no button called Skip renders anywhere on the onboarding page", () => {
    assert.ok(!/>Skip</.test(stripped), "no >Skip< in any rendered button");
    assert.ok(!/>\s*Skip\s*</.test(PAGE), "no Skip label at all, even unwrapped");
    /* The old Skip onClicks are gone with the buttons. */
    assert.ok(!/onClick=\{\(\) => commit\(null\)\}/.test(stripped), "the main row's Skip onClick is gone");
    assert.ok(!/onClick=\{\(\) => saveFollowUp\(null\)\}/.test(stripped), "the follow-up card's Skip onClick is gone");
  });

  test("the main question row is Back and Next, nothing between", () => {
    assert.match(PAGE, /\{index > 0 && \(/, "Back stays, first question aside");
    assert.match(PAGE, /\{isLast \? "Finish" : "Next"\}/, "Next stays (Finish on the last question)");
    assert.match(PAGE, /disabled=\{\(!canContinue && !canPassEmpty\) \|\| thinking\}/,
      "Next is enabled for an empty optional question (canPassEmpty) and gated as before otherwise");
    assert.match(PAGE, /commit\(current\.trim\(\) === "" && !q\.mandatory \? null : current\.trim\(\)\)/,
      "Next on an empty optional question commits null - the skip Skip used to perform");
  });

  test("an optional question never traps: empty passes; mandatory still requires an answer", () => {
    assert.match(PAGE, /const canPassEmpty =\n\s*!q\.mandatory && !ruleError && !cityClash && !needsDetail/,
      "canPassEmpty is exactly the non-mandatory, coherent-control case (a move-from/settle-in city clash blocks even an optional pass, PM 2026-12-24)");
    assert.ok(PAGE.includes("A MANDATORY question keeps its disabled Next"),
      "mandatory questions are called out: no silent way around them");
  });

  test("the follow-up card has one button: Next, saving the reply or moving on", () => {
    assert.match(PAGE, /saveFollowUp\(followReply\.trim\(\) \|\| null\)/,
      "Next saves the typed reply, and an empty box moves the flow on");
    assert.ok(!/disabled=\{followReply\.trim\(\) === ""\}/.test(stripped),
      "Next is no longer disabled by an empty follow-up box");
    assert.match(stripped, /Optional: answer in your own words, or press Next to move on\./,
      "the note under the card speaks of Next, not of skipping");
  });

  test("the skip machinery underneath is intact, only the button is gone", () => {
    assert.match(PAGE, /if \(stored === null\) \{/, "commit(null) still holds the non-answer");
    /* The loop became applySkips on 2026-12-14, which honours a skip ONLY
       when the answer is actually there (PM report: seven questions were
       never asked because the review named them without pinning any of
       them). The review's silent skip list still works - that is the rule
       this test defends - it just cannot silence a question Ally has no
       answer for. */
    assert.match(PAGE, /applySkips\(r\.skip, nextSkipped, nextAnswers\)/,
      "the AI review's silent skip list still works (PM rules 2026-12-03 and 2026-12-04)");
    assert.match(PAGE, /if \(value !== undefined && String\(value\)\.trim\(\) !== ""\) into\[k\] = true;/,
      "and it is honoured only with a value behind it");
    assert.match(PAGE, /async function saveFollowUp\(reply: string \| null\)/,
      "saveFollowUp still accepts the null path");
  });
});
