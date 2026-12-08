import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* PM rule 2026-12-08, verbatim: "User MUST not be allowed to select
 * mutually exclusive descriptions. e.g student cant be retired."
 * Screenshot: the occupation screen with ALL six chips selected -
 * Student, Working professional, Homemaker, Freelancer, Currently not
 * working, Retired - which is a person who is a studying working
 * retired homemaker freelancer with no work.
 */
import { questionByKey, QUESTIONS } from "../../src/frontend/lib/onboarding.ts";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");

describe("mutually exclusive descriptions", () => {
  test("THE QUESTION: occupation is exclusive - one description, not all that fit", () => {
    const occ = questionByKey("occupation")!;
    assert.equal(occ.exclusive, true, "the occupation question must be flagged exclusive");
    assert.equal(occ.prompt, "Which of these describes you best?", "the prompt must not say 'pick all' on a one-of question");
    assert.equal(occ.prompt.includes("Pick all"), false);
  });

  test("THE SCREEN: a tap on an exclusive question REPLACES the selection, never adds", () => {
    const PAGE = F("app", "onboarding", "page.tsx");
    assert.match(
      PAGE,
      /const next = q\.exclusive\s*\n\s*\? \(multiNow\.includes\(o\) \? \[\] : \[o\]\)/,
      "on an exclusive question, tapping a chip must select it alone (or clear it if it was the pick)",
    );
    const occ = questionByKey("occupation")!;
    for (const other of ["Retired", "Working professional", "Homemaker", "Freelancer", "Currently not working"]) {
      if (occ.options!.includes(other) === false)
        throw new Error("option list changed - update this test");
    }
  });

  test("THE PREFILL: a stored multi-answer hydrates as ONE value on an exclusive question", () => {
    const PAGE = F("app", "onboarding", "page.tsx");
    assert.match(
      PAGE,
      /q\.exclusive\s*\n\s*\? \(answers\[q\.key\] \?\? ""\)\.split\(MULTI_SEP\)\.filter\(Boolean\)\.slice\(0, 1\)/,
      "a legacy multi-answer on an exclusive question must show its first value only, never the whole contradictory set",
    );
  });

  test("only questions whose options are exclusive by MEANING are flagged - languages and food keep some-of", () => {
    const exclusiveKeys = QUESTIONS.filter((q) => q.exclusive).map((q) => q.key);
    assert.deepEqual(exclusiveKeys, ["occupation"],
      "exclusive is for options that describe one situation at a time; languages, cuisines and preferences honestly combine and must stay some-of");
  });
});
