/* PM 2026-12-24: "User had answered these questions. User is still being
   asked." (three screenshots: question 10 of 25 / 10 of 26 re-asked after
   a resume).
 *
 * Cause: the draft stores `i`, a position in the flow AS IT WAS. Restored
 * answers can shrink or reorder the applicable flow (conditional
 * questions come and go), so the raw clamp `applicable[min(i, len-1)]`
 * landed on a question already answered. advance() already skipped
 * settled questions on Next; the render did not.
 *
 * Fix: firstOpenIndex() in lib/clarify.ts walks from the stored position
 * to the first still-open question, with the same two exceptions as
 * advance(): list questions (re-shown to add to) and review-filled
 * mandatory keys (shown once with the pinned value). The page render now
 * uses it instead of the raw clamp. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstOpenIndex, LIST_QUESTIONS } from "../../src/frontend/lib/clarify.ts";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend", "app", "onboarding", "page.tsx"), "utf8",
);

const flow = (...keys: string[]) => keys.map((key) => ({ key }));

describe("firstOpenIndex never lands on an answered question", () => {
  test("stored position pointing at an answered question walks to the first open one", () => {
    const f = flow("a", "b", "c", "d", "e");
    const answers = { a: "1", b: "2", c: "3", d: "4" };
    /* stored i=3, but d is answered and the flow has shifted */
    assert.equal(firstOpenIndex(f, 3, answers, {}), 4);
  });

  test("a shorter restored flow: stored i beyond the end clamps, then walks", () => {
    const f = flow("a", "b", "c");
    const answers = { a: "1", b: "2", c: "3" };
    /* everything answered: keep the position, do not invent a redirect */
    assert.equal(firstOpenIndex(f, 10, answers, {}), 2);
  });

  test("an unanswered stored position is kept as-is", () => {
    const f = flow("a", "b", "c");
    assert.equal(firstOpenIndex(f, 1, { a: "1" }, {}), 1);
  });

  test("skipped questions count as settled too", () => {
    const f = flow("a", "b", "c");
    assert.equal(firstOpenIndex(f, 0, {}, { a: true }), 1);
  });

  test("list questions are re-shown even when answered", () => {
    const key = LIST_QUESTIONS[0];
    const f = flow("a", key, "b");
    assert.equal(firstOpenIndex(f, 1, { a: "1", [key]: "veg" }, {}), 1);
  });

  test("review-filled mandatory keys are still shown once", () => {
    const f = flow("a", "b", "c");
    assert.equal(firstOpenIndex(f, 1, { a: "1", b: "review-filled" }, {}, ["b"]), 1);
  });

  test("empty flow returns the position", () => {
    assert.equal(firstOpenIndex([], 5, {}, {}), 5);
  });
});

describe("the onboarding page render uses firstOpenIndex, not the raw clamp", () => {
  test("the index is computed with answers/skipped/mustAsk", () => {
    assert.match(PAGE, /const index = firstOpenIndex\(applicable, i, answers, skipped, mustAsk\);/);
    assert.doesNotMatch(PAGE, /const index = Math\.min\(i, applicable\.length - 1\);/);
  });
});
