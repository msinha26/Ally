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
    assert.match(ONBOARDING, /if \(q\.key === "anchor_address"\) return WORK_OR_STUDY\.has\(a\.moved_reason \?\? ""\)/);
    /* The store finds the area inside the typed name or address. */
    const STORE = F("lib", "store.ts");
    assert.match(
      STORE,
      /text\.toLowerCase\(\)\.includes\(a\.name\.toLowerCase\(\)\)/,
      "the pin is set when one of the city's areas appears in the typed words",
    );
  });
});
