/* PM 2026-12-08, two verbatim instructions, one screen:
 *
 * "Current city = city you moved from or moving from. So, current city
 * can be removed." - the Profile's "Current city" row repeated a fact the
 * move rows already carry, and it is gone.
 *
 * "Value for Office or value for college needs to be captured." - the
 * Office or college row now shows the person's own words first: the
 * office or college name or address exactly as the onboarding question
 * captured it, falling back to the area pin the edit form sets, and only
 * then "not set".
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applicableFor, questionByKey, type Answers } from "../../src/frontend/lib/onboarding.ts";

const keys = (a: Answers) => applicableFor(a).map((q) => q.key);

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const PROFILE = F("app", "(app)", "profile", "page.tsx");
const ONBOARDING = F("lib", "onboarding.ts");

describe("the Profile summary rows (PM 2026-12-08)", () => {
  test("Current city is gone: the move rows carry the city", () => {
    assert.ok(!/label="Current city"/.test(PROFILE), "the Current city row is removed");
    assert.match(PROFILE, /label="Moved from"/);
    assert.match(PROFILE, /label="Moved here"/);
  });

  test("Office or college shows the captured answer first, verbatim", () => {
    assert.match(
      PROFILE,
      /m\.onboardingAnswers\.anchor_address\?\.value \?\? m\.basics\.anchorName \?\? "not set"/,
      "the row prefers the person's own words, then the area pin, then not set",
    );
    assert.match(PROFILE, /label="Office or college"/);
  });
});

describe("the office-or-college capture is on the move branch (PM 2026-12-08)", () => {
  test("the question is the FOLLOWING question after moved_reason, and only the move answers open it", () => {
    /* The branch lives in applicableFor, next to the home_area branch,
       against a closed set of the six forms moved_reason can hold. */
    assert.match(ONBOARDING, /key: "anchor_address", group: "situation"/);
    /* The gate GREW on 2026-12-13 - occupation opens it too, and it is
       asked only of someone still without a place - but the move branch
       this test was written for is still one of the ways in. */
    assert.match(ONBOARDING, /if \(q\.key === "anchor_address"\) \{/);
    assert.match(ONBOARDING, /WORK_OR_STUDY\.has\(a\.moved_reason \?\? ""\)/);
    /* Matched against the chips exactly since 2026-12-13, not by a loose
       search over the text. */
    assert.match(ONBOARDING, /does\.includes\("Student"\)/);
    assert.match(ONBOARDING, /does\.includes\("Working professional"\)/);
    /* The store finds the area inside the typed name or address. */
    const STORE = F("lib", "store.ts");
    assert.match(
      STORE,
      /text\.toLowerCase\(\)\.includes\(a\.name\.toLowerCase\(\)\)/,
      "the pin is set when one of the city's areas appears in the typed words",
    );
  });
});

/* PM 2026-12-08, verbatim: "If the user has not found a place yet to stay
 * long term, ask the user whether they intend to stay closer to office or
 * college (preferred within 10 km radius)?" - the typed flow asks what the
 * voice round asks (the SAME key, so neither path re-asks the other), on
 * the same branch as home_area: only someone without a long term place.
 */
describe("the stay-closer question, asked only of someone still hunting (PM 2026-12-08)", () => {
  const q = questionByKey("anchor_nearer")!;

  test("it is the question right after anchor_address, on the next screen (PM 2026-12-09)", () => {
    /* SUPERSEDED: the 2026-12-08 position right after home_area. PM
       2026-12-09, verbatim: "THEN THE NEXT QUESTION ON THE NEXT SCREEN
       WILL BE - "WOULD YOU PREFER STAYING NEAR THE {OFFICE
       NAME/COLLEGE NAME}. If yes, would a max distance of 10 km be
       fine to commute?" - the stay-nearer question names the office
       or college the person just typed, so it follows anchor_address,
       not home_area. */
    const order = keys({ has_place: "Not yet", moved_reason: "I moved for a job" });
    assert.equal(order.indexOf("anchor_nearer"), order.indexOf("anchor_address") + 1,
      "the next screen after the name/address question");
  });

  test("its prompt names the typed office or college, with the 10 km ask", () => {
    /* CHANGED 2026-12-10. The prompt used to paste the WHOLE address in,
       and name it with "the". PM, verbatim: "You don't need to write the
       full address because it looks very clumsy. You just have to write
       the company or the office name and slash and dash the pin code in
       the question so that it looks cleaner." The 2026-12-09 rule this
       test defends - the question names the anchor, on the next screen,
       with the 10 km ask - is unchanged; only how much of it is said. */
    /* PM 2026-12-09, verbatim: "WOULD YOU PREFER STAYING NEAR THE
       {OFFICE NAME/COLLEGE NAME}. If yes, would a max distance of
       10 km be fine to commute?" */
    const q2 = questionByKey("anchor_nearer")!;
    assert.equal(
      q2.promptFor!({ anchor_address: "Infosys, Electronic City" }),
      "Would you prefer staying near Infosys? If yes, would a max distance of 10 km be fine to commute?",
    );
    assert.match(
      q2.promptFor!({}),
      /Would you prefer staying near your office or college\? If yes, would a max distance of 10 km be fine to commute\?/,
      "with no anchor name to name, the generic wording",
    );
  });

  test("it applies exactly where home_area applies: not once a place is found", () => {
    /* NARROWED 2026-12-14: has_place is still the gate, but it is no
       longer the ONLY one - there has to be something to be near. PM
       report: a UPSC aspirant who moved because their parents did was
       asked about "your office or college", which they do not have, so
       "the question becomes wrong to be asked". The fixtures below name
       an anchor so the has_place branch is what is being tested. */
    const anchored = { occupation: "Student" };
    assert.ok(keys({ ...anchored, has_place: "Not yet" }).includes("anchor_nearer"));
    assert.ok(keys({ ...anchored, has_place: "Staying somewhere temporary" }).includes("anchor_nearer"));
    assert.ok(keys(anchored).includes("anchor_nearer"),
      "the flow reaches it only after has_place, so an unanswered has_place is the no-place branch");
    assert.ok(!keys({ ...anchored, has_place: "Yes" }).includes("anchor_nearer"),
      "someone with a long term place is not asked where they would rather live");
    /* Whoever moved counts as an anchor too, even with no occupation. */
    assert.ok(keys({ moved_for_who: "my parents", has_place: "Not yet" }).includes("anchor_nearer"));
  });

  test("the 10 kilometre preference rides in the options", () => {
    assert.equal(q.type, "choice");
    assert.ok(q.options!.some((o) => o.includes("within 10 kilometres")),
      "a yes stores the radius with the intent (PM: preferred within 10 km radius)");
    assert.ok(q.options!.some((o) => /^No,/.test(o)), "a no stores no constraint");
    assert.match(q.help ?? "", /10 kilometre/);
  });

  test("it is the SAME key the voice round asks, so neither path re-asks the other", () => {
    const VOICE = F("lib", "voiceRound.ts");
    assert.match(VOICE, /key: "anchor_nearer"/);
  });
});
