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
  join(import.meta.dirname, "..", "..", "src/frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8",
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

describe("PM 2026-12-24: 'I've been living here' makes the member settled (Helper pill)", () => {
  test("applyOnboardingAnswers maps is_new=NO to memberKind 'settled'", async () => {
    const store = await import("../../src/frontend/lib/store.ts");
    const auth = await import("../../src/frontend/lib/auth.ts");
    store.resetStore();
    const r = auth.createAccount({ email: "settled@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    assert.equal(store.currentUser().memberKind, "newcomer", "starts as newcomer");
    store.applyOnboardingAnswers({ is_new: "No, I've been living here a while" } as never, "s");
    assert.equal(store.currentUser().memberKind, "settled", "living-here answer settles the member");
    store.resetStore();
    const r2 = auth.createAccount({ email: "newbie2@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r2.token);
    store.setActingUser(r2.account.userId);
    store.applyOnboardingAnswers({ is_new: "Yes, I'm new here" } as never, "s");
    assert.equal(store.currentUser().memberKind, "newcomer", "new-here answer keeps newcomer");
  });
});

describe("PM 2026-12-24: Next is disabled until the shown question is answered", () => {
  test("canPassEmpty is gone - the gate is canContinue alone, and commit never receives null", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8");
    assert.match(PAGE, /const canPassEmpty = false;/);
    assert.match(PAGE, /disabled=\{!canContinue \|\| thinking\}/);
    assert.match(PAGE, /commit\(current\.trim\(\)\);/);
    assert.doesNotMatch(PAGE, /commit\(current\.trim\(\) === ""/);
    /* canContinue itself requires a non-empty current answer */
    assert.match(PAGE, /const canContinue =\s*\n?\s*current\.trim\(\) !== ""/);
  });
});

describe("PM 2026-12-24: Back/Next walk the shown-question history", () => {
  test("a history stack exists; advance pushes through goTo", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8");
    assert.match(PAGE, /const \[hist, setHist\] = useState<number\[\]>\(\[boot\.i\]\)/);
    assert.match(PAGE, /const \[pos, setPos\] = useState\(0\)/);
    assert.match(PAGE, /const goTo = \(n: number\) => \{/);
    assert.match(PAGE, /if \(next < 0\) \{ toReview\(\); return; \}\s*\n\s*goTo\(next\);/);
  });

  test("Back pops to the previous shown question; Next-after-Back returns forward", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8");
    const back = PAGE.slice(PAGE.indexOf("function goBack"));
    assert.match(back, /if \(pos > 0\) \{\s*\n\s*setPos\(pos - 1\);\s*\n\s*setI\(hist\[pos - 1\]\);/);
    const btn = PAGE.slice(PAGE.indexOf('disabled={!canContinue || thinking}'));
    assert.match(btn, /if \(pos < hist\.length - 1\) \{\s*\n\s*setPos\(pos \+ 1\);\s*\n\s*setI\(hist\[pos \+ 1\]\);\s*\n\s*return;\s*\n\s*\}/);
  });

  test("hydrate resets the history to the restored position", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8");
    assert.match(PAGE, /setHist\(\[restored\]\);\s*\n\s*setPos\(0\);/);
  });
});

describe("PM 2026-12-24: the tab draft is bound to the signed-in account", () => {
  test("readDraftFor refuses a draft owned by another account", async () => {
    const od = await import("../../src/frontend/lib/onboardingDraft.ts");
    assert.equal(typeof od.readDraftFor, "function");
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboardingDraft.ts"), "utf8");
    assert.match(src, /if \(d\.userId && userId && d\.userId !== userId\) return \{ \.\.\.EMPTY_DRAFT \};/);
    assert.match(src, /userId\?: string;/);
  });

  test("the onboarding page is a server wrapper passing account.userId; the flow boots via readDraftFor", () => {
    const page = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    assert.match(page, /const \{ account \} = await requireUser\(\);/);
    assert.match(page, /<OnboardingFlow userId=\{account\.userId\} \/>/);
    const flow = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"), "utf8");
    assert.match(flow, /useState\(\(\) => readDraftFor\(userId\)\)/);
    assert.match(flow, /const now = \{ userId, answers, skipped, i, text: draft/);
  });
});
