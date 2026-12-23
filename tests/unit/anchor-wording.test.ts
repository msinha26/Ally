/* PM rule 2026-12-09, verbatim: "Since the user mentioned in "tell me
   about yourself" that she moved because her husband had to move for
   work, ask in the question - What is your husband's office name and
   address? If the user had mentione earlier that she moved because of
   HER work, ask -"What is your office name and address in your new city?", If the user
   mentioned in "tell me about yourself" that she moved because she got
   admission in a college in the city, ask - "what is your college ame
   and adress"? THEN THE NEXT QUESTION ON THE NEXT SCREEN WILL BE -
   "WOULD YOU PREFER STAYING NEAR THE {OFFICE NAME/COLLEGE NAME}. If
   yes, would a max distance of 10 km be fine to commute?"

   Two changes: the office-or-college question asks with the PM's own
   three wordings, one per branch of the stored moved_reason answer
   (the AI review maps Tell Me About Yourself to that closed set; no
   free text is ever read to decide, PM rule 2026-12-04); and the
   stay-nearer question follows it on the NEXT screen, naming the
   office or college the person just typed, with the 10 km ask. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applicableFor, questionByKey, type Answers } from "../../src/frontend/lib/onboarding.ts";

const keys = (a: Answers) => applicableFor(a).map((q) => q.key);
const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const ONB = F("lib", "onboarding.ts");

/* Quoted PM prose must never trip a pin, so comments are stripped first. */
const stripped = ONB.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the office-or-college question asks per move reason (PM rule 2026-12-09)", () => {
  const q = questionByKey("anchor_address")!;

  test("the PM instruction is quoted at both changed questions", () => {
    assert.ok((ONB.match(/husband had\s*\n?\s*to move for work/g) ?? []).length >= 1,
      "quoted beside the anchor_address wordings");
    assert.ok(ONB.includes("THEN THE NEXT QUESTION ON THE NEXT SCREEN"),
      "quoted beside the moved anchor_nearer question");
    assert.ok(!stripped.includes("husband had to move for work"),
      "the quote lives in comments, and comments never render");
  });

  test("the spouse's-office wording, for a spouse's-work move", () => {
    /* CHANGED 2026-12-13, PM: "Since your spouse is a professional, what
       is your spouse's office name and address?" - which also stops the
       screen assuming a husband. The 2026-12-09 wording said "husband"
       because the report behind it came from a woman whose husband had
       moved; it was never meant as the general case. */
    assert.equal(q.promptFor!({ moved_reason: "I moved for my spouse's job" }),
      "Since your spouse is a professional, what is your spouse's office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "transfer" }), "Since your spouse is a professional, what is your spouse's office name and address in your new city?");
  });

  test("the your-office wording, for her own work", () => {
    assert.equal(q.promptFor!({ moved_reason: "I moved for a job" }),
      "What is your office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "job" }),
      "What is your office name and address in your new city?");
  });

  test("the your-college wording, for a studies move", () => {
    assert.equal(q.promptFor!({ moved_reason: "I moved for my studies" }),
      "What is your college name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "study" }),
      "What is your college name and address in your new city?");
  });
});

describe("the stay-nearer question names the anchor, on the next screen (PM rule 2026-12-09)", () => {
  const q = questionByKey("anchor_nearer")!;

  test("it is the question right AFTER anchor_address", () => {
    const order = keys({ has_place: "Not yet", moved_reason: "I moved for a job" });
    assert.equal(order.indexOf("anchor_nearer"), order.indexOf("anchor_address") + 1,
      "the PM's own order: name or address first, then the near-it question on the next screen");
    assert.ok(order.indexOf("anchor_nearer") > order.indexOf("home_area"),
      "it no longer sits right after home_area");
  });

  test("the prompt names the typed office or college, with the 10 km ask", () => {
    /* CHANGED 2026-12-10. The prompt used to paste the WHOLE address in,
       and name it with "the". PM, verbatim: "You don't need to write the
       full address because it looks very clumsy. You just have to write
       the company or the office name and slash and dash the pin code in
       the question so that it looks cleaner." The 2026-12-09 rule this
       test defends - the question names the anchor, on the next screen,
       with the 10 km ask - is unchanged; only how much of it is said. */
    assert.equal(
      q.promptFor!({ anchor_address: "TCS, Whitefield" }),
      "Would you prefer staying near TCS? If yes, would a max distance of 10 km be fine to commute?",
    );
    assert.equal(
      q.promptFor!({ anchor_address: "St. Xavier's College" }),
      "Would you prefer staying near St. Xavier's College? If yes, would a max distance of 10 km be fine to commute?",
    );
  });

  test("with no anchor name to name, the generic wording, never braces", () => {
    const p = q.promptFor!({});
    assert.match(p, /Would you prefer staying near your office or college\?/);
    assert.ok(!p.includes("{"), "a literal placeholder must never render");
  });

  test("the branch is unchanged: still only someone without a long term place", () => {
    /* NARROWED 2026-12-14: has_place is still the gate, but it is no
       longer the ONLY one - there has to be something to be near. PM
       report: a UPSC aspirant who moved because their parents did was
       asked about "your office or college", which they do not have, so
       "the question becomes wrong to be asked". The fixtures below name
       an anchor so the has_place branch is what is being tested. */
    const anchored = { occupation: "Student" };
    assert.ok(keys({ ...anchored, has_place: "Not yet" }).includes("anchor_nearer"));
    assert.ok(!keys({ ...anchored, has_place: "Yes" }).includes("anchor_nearer"));
    /* And with NOTHING to be near, it is not asked at all. */
    assert.ok(!keys({ has_place: "Not yet", occupation: "Something else" }).includes("anchor_nearer"));
  });

  test("the 10 kilometre preference still rides in the options", () => {
    assert.ok(q.options!.some((o) => o.includes("within 10 kilometres")));
    assert.ok(q.options!.some((o) => /^No,/.test(o)));
  });
});
