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
    assert.match(ROUTE, /verdict: verdictOf\(raw\)/,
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
    assert.match(PAGE, /onClick=\{\(\) => commit\(null\)\}/, "main question Skip");
    assert.match(PAGE, /onClick=\{\(\) => saveFollowUp\(null\)\}/, "follow-up Skip");
  });

  test("every onboarding button is Next (PM 2026-12-07)", () => {
    assert.ok(!/>\s*Save\s*</.test(PAGE), 'the follow-up card must no longer say "Save"');
    assert.match(PAGE, /\{isLast \? "Finish" : "Next"\}/);
  });
});
