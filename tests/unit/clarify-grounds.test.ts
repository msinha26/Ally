/* A follow-up may not assert a history the person does not have.
 *
 * PM report 2026-12-07 (screenshot): "Any other areas you're considering?"
 * was shown to someone who had never named an area and was never asked for
 * one - home_area is not asked at all of a person who already has a place.
 * Verbatim: "User hasn't specified any area in the destination city. User
 * wasn't even asked to provide areas she is considering. The attached
 * question hence cant be shown if user has provided no area information."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { groundFollowUp } from "../../src/frontend/lib/clarify.ts";

describe("groundFollowUp", () => {
  test("THE SCREENSHOT: 'any other areas' is refused when no area was ever given", () => {
    const said = ["Moved here with my husband last month.", "Married"];
    assert.equal(groundFollowUp("Any other areas you're considering?", [], said), null);
  });

  test("the plain form of the same question IS askable", () => {
    const fu = groundFollowUp("Which areas are you considering?", [], ["Moved here with my husband."]);
    assert.ok(fu);
    assert.equal(fu.context, null, "nothing to refer back to, so no context line");
  });

  test("'other' is allowed once the areas are real, and they are shown", () => {
    const said = ["Still deciding between the two.", "Koramangala, Indiranagar"];
    const fu = groundFollowUp("Any other areas in the running?", ["Koramangala", "Indiranagar"], said);
    assert.ok(fu);
    assert.match(fu.context ?? "", /Koramangala, Indiranagar/);
  });

  test("an INVENTED ground is refused outright - the question would quote words she never said", () => {
    const said = ["I like biryani"];
    assert.equal(groundFollowUp("Besides Whitefield, anywhere else?", ["Whitefield"], said), null);
  });

  test("one invented ground poisons a whole list", () => {
    const said = ["Koramangala is where I'm looking"];
    assert.equal(
      groundFollowUp("Any others?", ["Koramangala", "Indiranagar"], said),
      null,
      "Indiranagar was never said",
    );
  });

  test("the biryani case still works: grounds carry the partial answer", () => {
    const fu = groundFollowUp("Got biryani. What else do you usually eat?", ["biryani"], ["I love biryani"]);
    assert.ok(fu);
    assert.match(fu.context ?? "", /biryani/);
  });

  test("verbatim copying forgives case and punctuation, not paraphrase", () => {
    const said = ["I'm from Lucknow, originally"];
    assert.ok(groundFollowUp("Anything else about Lucknow?", ["lucknow"], said), "case only");
    assert.equal(groundFollowUp("Anything else about home?", ["Uttar Pradesh"], said), null, "inferred, not said");
  });

  test("every back-reference word is caught without grounds", () => {
    for (const q of [
      "Any other areas?", "What else do you eat?", "Besides that, anything?",
      "Any additional languages?", "Tell me more about that?", "Apart from that, anything?",
    ]) {
      assert.equal(groundFollowUp(q, [], ["hello"]), null, q);
    }
  });

  test("an empty question is never a follow-up", () => {
    assert.equal(groundFollowUp("   ", [], ["hello"]), null);
  });
});

/* A non-answer does not advance the flow.
 *
 * PM report 2026-12-07, verbatim: "The answer user provided didn't actually
 * answer the qustion. Yet when save was pressed, the answer was saved and
 * user was able to navigate to next screen. Ideally, system must prompt the
 * user on the same screen to provide a valid ad clear response that answers
 * the question."
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"),
  "utf8",
);
const ROUTE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "clarify", "route.ts"),
  "utf8",
);

describe("a vague or silent answer holds the screen", () => {
  test("the verdict actually reaches the client (it never used to)", () => {
    /* Since 2026-12-07 the returned verdict can be OVERRIDDEN when the
       model contradicts itself - it said vague and also wrote what it
       learned. It must still return one. */
    assert.match(ROUTE, /verdict: contradicted \? "partial" : verdictOf\(raw\)/,
      "the route must return the verdict, not just use it server-side");
  });

  test("BOTH save paths gate on it - the main question and the follow-up reply", () => {
    const gates = PAGE.match(/r\.verdict === "vague" \|\| r\.verdict === "silent"/g) ?? [];
    assert.equal(gates.length, 2,
      "one gate for commit(), one for saveFollowUp() - the reported bug was the missing second");
  });

  test("an AI outage never traps a person: no verdict means advance", () => {
    /* noneResult carries no verdict, so the gate is false and the flow
       moves. A model that cannot answer must not become a locked door. */
    assert.match(ROUTE, /return \{ extracted: \{\}, followUp: null, source: "none" \}/);
  });

  test("Skip survives the gate on both screens", () => {
    /* SUPERSEDED 2026-12-09 (PM: "SKIP button MUST NEVER BE SHOWN FOR ANY
       QUESTION"): the Skip button no longer renders on either card, so the
       old pins on its onClicks are gone with it. What still holds, and is
       pinned in tests/unit/skip-button.test.ts: no button called Skip
       anywhere on the page, and the empty-answer paths (Next on an empty
       optional box; Next on an empty follow-up box) run the same commit /
       saveFollowUp null the buttons did. The gate itself is unaffected. */
    assert.ok(!/>Skip</.test(PAGE), "no Skip button renders on any question");
    /* PM 2026-12-24: every shown question is mandatory - the empty-pass is
       gone, so Next commits current.trim() and is disabled while empty. */
    assert.match(PAGE, /commit\(current\.trim\(\)\);/,
      "Next commits the current answer; no null commit remains");
    assert.match(PAGE, /saveFollowUp\(followReply\.trim\(\) \|\| null\)/,
      "Next on an empty follow-up box saves nothing and moves on");
  });

  test("every onboarding button is Next (PM 2026-12-07)", () => {
    assert.ok(!/>\s*Save\s*</.test(PAGE), 'the follow-up card must no longer say "Save"');
    assert.match(PAGE, /\{isLast \? "Finish" : "Next"\}/);
  });
});

/* Brief is not vague, and a misjudgement cannot trap anyone.
 *
 * PM 2026-12-07, twice: "I usually sleep a lot" for "What does your typical
 * weekday look like?", and "I like to just take a nap" for "How do you like
 * to spend a weekend?" Both were told "That didn't answer the question yet."
 * Both had answered.
 */
describe("a short answer is still an answer", () => {
  const F3 = (...p: string[]) =>
    readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
  const LIVE = F3("lib", "prompts", "onboarding-clarifier.v26.md");
  const ONB = F3("app", "onboarding", "page.tsx");

  test("the prompt gives a TEST, not just more examples", () => {
    /* Every example under VAGUE was contentless, and nothing separated
       SAID LITTLE from SAID NOTHING, so the model read thin as vague. */
    assert.match(LIVE, /BRIEF IS NOT VAGUE/);
    assert.match(LIVE, /ONE FACT about the topic that you did not know/);
  });

  test("both reported answers are named in it", () => {
    assert.match(LIVE, /"I usually sleep a lot"\s*->\s*a fact about her weekday/);
    assert.match(LIVE, /it refuses to let her past a question she has already answered/);
  });

  test("v24 predates it, and is kept (PRD 12.8)", () => {
    const v24 = F3("lib", "prompts", "onboarding-clarifier.v24.md");
    assert.ok(!/BRIEF IS NOT VAGUE/.test(v24));
    const v25 = F3("lib", "prompts", "onboarding-clarifier.v25.md");
    assert.ok(!/RESTING IS AN ANSWER/.test(v25), "v25 is kept as it was");
  });

  test("THE SAFETY NET: a question holds at most once", () => {
    /* The prompt is the real fix, but a model will misjudge again and
       the cost of THIS mistake is being unable to pass a question you
       have answered. Answer again and the flow moves on. */
    assert.match(ONB, /heldOnce/);
    /* THREE gates since 2026-12-10, not two. The address hold added by the
       PM's "cannot be found on map" rule is the same kind of thing and
       needs the same safety net: an address Ally cannot find must stop the
       person once, never trap them on the question. */
    assert.equal((ONB.match(/&& !heldOnce\[/g) ?? []).length, 3,
      "three gates - the question, the follow-up reply, and the address");
    assert.match(ONB, /setHeldOnce\(\(h\) => \(\{ \.\.\.h, \[q\.key\]: true \}\)\)/);
  });

  test("the loop-breaker never reads her words", () => {
    /* It counts attempts, which is why PM rule 2026-12-04 is untouched:
       no deterministic rule looks at the answer. */
    assert.match(ONB, /never reads her words/);
  });
});
