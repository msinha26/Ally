/* The flow never wraps back to question 1.
 *
 * PM report 2026-12-07, verbatim: "After user answered the question -->
 * 'What are you looking from the app', the user was automatically taken to
 * the 1st question --> tell me your name. IT MUST NOT HAPPEN. ONCE ALL
 * ONBOARDING QUESTIONS ARE ANSWERED BY USER, USER MUST SEE HIS / HER
 * PROFILE AND SUMMARY SUMMARY WHICH HE/SHE CAN APPROVE."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QUESTIONS, screenFlow, type Answers, type Question } from "../../src/frontend/lib/onboarding.ts";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"),
  "utf8",
);

/** advance()'s decision, mirrored from app/onboarding/OnboardingFlow.tsx. */
function advance(
  ans: Answers, skip: Record<string, boolean>, fromKey: string,
  /* PM 2026-12-21: mandatory questions the AI review ANSWERED and the
     person has not been shown. Answered but not settled - the walk must
     stop on them, or a mandatory question disappears through the second
     door (see mandatory-not-silently-answered.test.ts). */
  mustAsk: string[] = [],
): number | "review" {
  const flow = screenFlow(ans, skip);
  const answered = (x: Question) => ans[x.key] !== undefined || skip[x.key];
  const settled = (x: Question) => answered(x) && !mustAsk.includes(x.key);
  if (flow.every(settled)) return "review";
  const here = flow.findIndex((x) => x.key === fromKey);
  let next = here === -1 ? flow.findIndex((x) => !settled(x)) : here + 1;
  if (next >= flow.length) next = flow.findIndex((x) => !settled(x));
  return next < 0 ? "review" : next;
}

describe("advance never wraps to question 1", () => {
  test("looking_for is question 13 of 32, NOT the last - so this was never an off-by-one", () => {
    /* 32 = 31 plus the stay-closer question, shown only when the person
       has not found a place yet. CHANGED 2026-12-09 (PM rule: the
       stay-closer question moved after anchor_address, off the essential
       run), so looking_for slides up one slot in the catalogue. */
    /* 8 -> 10 on 2026-12-13: anchor_address and anchor_nearer moved up to
       sit right after the areas question (PM: "Ask this question AFTER
       'What areas are you planning to stay at?'"), so looking_for slides
       two slots down the catalogue. The point of this test is unchanged -
       it is NOT the last question, so advancing from it cannot wrap. */
    const keys = QUESTIONS.map((q) => q.key);
    /* 12 -> 13 on 2026-12-20: the native place moved up to sit beside
       "Where did you move from?", so everything after it slides one. */
    /* 13 -> 14 on 2026-12-20: anchor_goes_out ("do you go out to an
       office or campus, or work from home?") joined the catalogue just
       before the areas question, after a home-schooled student was asked
       for a college address they do not have. It is NOT in this default
       flow - with an empty answer set nothing says they have a campus or
       an office - so only the catalogue index moves, not the count. */
    assert.equal(keys.indexOf("looking_for"), 14);
    /* 32 -> 31 on 2026-12-14: anchor_nearer is no longer asked when
       Ally knows of NOTHING to be near. PM report: a UPSC aspirant who
       moved because their parents did was asked whether they wanted to
       live within 10 km of "your office or college" - they have
       neither, so "the question becomes wrong to be asked". With an
       EMPTY answer set nothing is known yet, so it is out of this
       default flow and returns as soon as an anchor appears. */
    assert.equal(screenFlow({}, {}).length, 31, "30 plus the stay-closer question (PM 2026-12-08)");
  });

  test("THE REPORT: answering looking_for goes forward, never to question 1", () => {
    const flow = screenFlow({}, {});
    const ans: Answers = {};
    /* Everything up to AND INCLUDING looking_for, found by key rather
       than by a fixed count: the count was 10 until gender and age group
       moved to the front on 2026-12-13, and a fixture that drifts turns
       "advance forward" into "advance to the gap behind you". */
    for (const q of flow.slice(0, flow.findIndex((x) => x.key === "looking_for") + 1)) ans[q.key] = "x";
    const got = advance(ans, {}, "looking_for");
    assert.notEqual(got, 0, "question 1 is the bug");
    /* 9 -> 10 on 2026-12-13: anchor_address and anchor_nearer moved up
       to follow the areas question, so the first ten slots this test
       fills no longer reach looking_for, and the next unanswered slot is
       the one it sits in. The point of the test is unchanged: forward,
       never back to question 1. */
    /* 12 -> 11 on 2026-12-14: anchor_nearer leaves an empty-answer flow
       (see above), so the next unanswered slot moves up one. 11 -> 9 on
       2026-12-18: a stored answer now removes its own question from the
       flow (PM: never ask what was already answered), so the recomputed
       flow is shorter and the next unanswered slot sits two earlier. The
       point of the test is unchanged: forward, never back to question 1. */
    assert.equal(got, 9);
  });

  test("when the answered question LEAVES the flow, it still goes forward", () => {
    /* The AI review can name a question in skip_questions, so fromKey is
       gone from the recomputed flow. The old code fell back to `index`,
       a position in the PREVIOUS array. */
    const flow = screenFlow({}, {});
    const ans: Answers = {};
    /* Everything up to AND INCLUDING looking_for, found by key rather
       than by a fixed count: the count was 10 until gender and age group
       moved to the front on 2026-12-13, and a fixture that drifts turns
       "advance forward" into "advance to the gap behind you". */
    for (const q of flow.slice(0, flow.findIndex((x) => x.key === "looking_for") + 1)) ans[q.key] = "x";
    const after = screenFlow(ans, { looking_for: true });
    const got = advance(ans, { looking_for: true }, "looking_for");
    assert.notEqual(got, 0, "question 1 is the bug");
    /* Removing looking_for shifts every later index down by one, which is
       exactly why comparing raw indices across two flows was wrong. Assert
       on the QUESTION: the person must land on the one that followed it. */
    assert.equal(typeof got, "number");
    const landed = after[got as number];
    assert.ok(landed, "must land on a real question");
    assert.equal(ans[landed.key], undefined, "must land on something unanswered");
    const order = screenFlow({}, {}).map((x) => x.key);
    assert.ok(order.indexOf(landed.key) > order.indexOf("looking_for"), "forward, not back");
  });

  test("THE REQUIREMENT: everything answered means the review screen", () => {
    const ans: Answers = {};
    for (const q of QUESTIONS) ans[q.key] = "x";
    assert.equal(advance(ans, {}, "looking_for"), "review");
    assert.equal(advance(ans, {}, "a_key_that_is_gone"), "review");
  });

  test("everything SKIPPED also reaches the review, not question 1", () => {
    const skip: Record<string, boolean> = {};
    for (const q of QUESTIONS) skip[q.key] = true;
    assert.equal(advance({}, skip, "looking_for"), "review");
  });

  test("a gap left by going Back is returned to, not skipped past", () => {
    const flow = screenFlow({}, {});
    const ans: Answers = {};
    for (const q of flow) ans[q.key] = "x";
    delete ans[flow[3].key];
    /* 2026-12-18: stored answers drop out of the flow, so the recomputed
       flow is shorter and the gap sits at a new index - assert on the
       QUESTION landed on, not the raw number. */
    const gotGap = advance(ans, {}, flow[flow.length - 1].key);
    assert.notEqual(gotGap, 0, "never question 1");
    const gapFlow = screenFlow(ans, {});
    assert.equal(gapFlow[gotGap as number]?.key, flow[3].key, "lands back on the gap question");
  });

  test("the invariant is checked FIRST, on its own terms", () => {
    /* PM 2026-12-21: the predicate is `settled` now - answered AND seen by
       the person. The invariant it guards is unchanged and is what this
       pins: nothing left to ask means the review screen, checked first and
       before any arithmetic. What changed is that a mandatory question the
       AI review answered no longer counts as "nothing left to ask". */
    assert.match(PAGE, /if \(nextApplicable\.every\(settled\)\) \{ toReview\(\); return; \}/);
  });

  test("a mandatory question the review answered is NOT walked past", () => {
    const ans: Answers = {};
    for (const q of screenFlow({}, {})) ans[q.key] = "x";
    /* Everything answered, but has_place was answered by the REVIEW.
       The index is read off the flow ADVANCE will see: a full answer set
       branches differently from an empty one, so the two lists are not
       the same length (2026-12-18, the same trap as the gap test above). */
    const flow = screenFlow(ans, {});
    const i = flow.findIndex((q) => q.key === "has_place");
    assert.ok(i > 0, "has_place is in the flow, and not first");
    /* From the question immediately before it: the mirror above walks
       here + 1, so this is the step the real page's loop would otherwise
       have stepped over. */
    assert.equal(advance(ans, {}, flow[i - 1]!.key, ["has_place"]), i,
      "the flow stops on it instead of going to the review");
    assert.equal(advance(ans, {}, flow[0]!.key, []), "review",
      "and once the person has answered it, the review screen is reached");
  });
});

describe("the draft survives a remount", () => {
  const MOD = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboardingDraft.ts"),
    "utf8",
  );

  test("state is seeded FROM the draft, not from empty", () => {
    /* One read since 2026-12-20, shared by everything restored from it -
       the box in progress resumes from the same snapshot as the answers
       around it, so the two cannot disagree. */
    assert.match(PAGE, /const \[boot\] = useState\(\(\) => readDraftFor\(userId\)\);/);
    assert.match(PAGE, /useState<Answers>\(boot\.answers\)/);
    assert.match(PAGE, /useState\(boot\.i\)/);
    assert.match(PAGE, /useState\(boot\.text/, "the uncommitted box resumes too");
  });

  test("sessionStorage, not localStorage - the private attributes are in here", () => {
    /* Strip the comments first: the header explains WHY it is not
       localStorage, and matching that prose is not a test. */
    const code = MOD.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(code, /window\.sessionStorage/);
    assert.ok(!/localStorage/.test(code), "a draft must not outlive the browser session");
  });

  test("every storage access is guarded - a blocked store must not blank the screen", () => {
    assert.equal((MOD.match(/try \{/g) ?? []).length, 3, "read, write and clear each guarded");
    assert.match(MOD, /typeof window === "undefined"/);
  });

  test("the draft is cleared once the profile is saved", () => {
    const REVIEW = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "review", "ReviewForm.tsx"),
      "utf8",
    );
    assert.match(REVIEW, /clearOnboardingDraft\(\);/);
  });
});
