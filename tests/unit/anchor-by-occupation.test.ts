/* PM 2026-12-13, three instructions of one shape, then a fourth making
   the scope explicit: "Since you are a student, what is your
   college/university name and address? [mandatory] ONLY IF HE /SHE IS
   STUDENT".

   One question, three wordings, and the thing that decides is WHAT THEY
   DO - not why they moved. A student who moved for a spouse's job is
   still a student, and asking them for their spouse's office when they
   need to be near a campus is the wrong question. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { applicableFor, questionByKey, MULTI_SEP } from "../../src/frontend/lib/onboarding.ts";

const Q = questionByKey("anchor_address")!;
const asked = (a: Record<string, string>) =>
  applicableFor(a as never).some((x) => x.key === "anchor_address");
const wording = (a: Record<string, string>) => Q.promptFor!(a as never);
const NO_PLACE = { has_place: "Not yet", city: "the settle-in city" };

const STUDENT = "Since you are a student, what is your college/university name and address?";
const PRO = "Since you are a professional, what is your office name and address in the settle-in city?";
const SPOUSE = "Since your spouse is a professional, what is your spouse's office name and address?";

describe("the college question is asked ONLY of a student", () => {
  test("a student gets it", () => {
    assert.ok(asked({ ...NO_PLACE, occupation: "Student" }));
    assert.equal(wording({ ...NO_PLACE, occupation: "Student" }), STUDENT);
  });

  test("nobody else is ever called a student", () => {
    for (const does of ["Working professional", "Freelancer", "Homemaker",
                        "Currently not working", "Retired"])
      assert.notEqual(wording({ ...NO_PLACE, occupation: does }), STUDENT,
        `${does} must not be asked about a college`);
  });

  test("a student who is ALSO working is still asked about the campus", () => {
    assert.equal(
      wording({ ...NO_PLACE, occupation: `Student${MULTI_SEP}Working professional` }),
      STUDENT, "they have to get to classes wherever else they go");
  });

  test("the chips are matched exactly, not searched for", () => {
    /* A loose /student/ would also fire on a typed detail like "student
       counsellor"; occupation is a closed six-option list. */
    assert.notEqual(wording({ ...NO_PLACE, occupation: "student counsellor" }), STUDENT);
  });
});

describe("the other two wordings, and who gets nothing", () => {
  test("a working professional and a freelancer are asked about an office", () => {
    assert.equal(wording({ ...NO_PLACE, occupation: "Working professional" }), PRO);
    assert.equal(wording({ ...NO_PLACE, occupation: "Freelancer" }), PRO);
  });

  test("a spouse's move asks about the spouse, without assuming a husband", () => {
    assert.equal(wording({ ...NO_PLACE, occupation: "Homemaker", moved_reason: "transfer" }), SPOUSE);
    assert.ok(!SPOUSE.includes("husband"));
  });

  test("a homemaker, a retiree and someone not working are not asked at all", () => {
    for (const does of ["Homemaker", "Currently not working", "Retired"])
      assert.equal(asked({ ...NO_PLACE, occupation: does }), false,
        `${does} has no office or campus to be near`);
  });
});

describe("and only of someone who still needs somewhere to live", () => {
  test("a student who already has a place is not asked", () => {
    assert.equal(asked({ has_place: "Yes", occupation: "Student" }), false,
      "the address exists to measure a commute from; they have nothing left to measure");
  });

  test("temporary accommodation still counts as needing a place", () => {
    assert.ok(asked({ has_place: "Staying somewhere temporary", occupation: "Student" }));
  });

  test("it is mandatory, which cannot trap anyone it is not asked of", () => {
    assert.equal(Q.mandatory, true);
    assert.equal(asked({ has_place: "Yes", occupation: "Student" }), false);
  });

  test("its follow-up still comes on the very next screen (PM 2026-12-09)", () => {
    const order = applicableFor({ ...NO_PLACE, occupation: "Student" } as never).map((q) => q.key);
    assert.equal(order.indexOf("anchor_nearer"), order.indexOf("anchor_address") + 1);
  });
});
