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

/* PM 2026-12-20: the student question names the settle-in city too, the
   same shape the professional one took on 2026-12-18. NO_PLACE sets
   city to the literal "the settle-in city", so the interpolation shows
   here as plainly as it reads on the screen. */
const STUDENT = "Since you are a student, what is your college/university name and address in the settle-in city?";
const PRO = "Since you are a professional, what is your office name and address in the settle-in city?";
/* PM 2026-12-20: the city is named here too, so one screen does not ask
   half its variants with the city and half without. NO_PLACE sets city
   to the literal "the settle-in city". */
const SPOUSE = "Since your spouse is a professional, what is your spouse's office name and address in the settle-in city?";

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

describe("WHY they moved wins when they moved for SOMEONE ELSE (PM 2026-12-20)", () => {
  /* Reported: a working professional said his wife got a job and he moved
     to Gurugram for it. He was asked "Since you are a professional, what
     is your office name and address in Gurugram?"

     The occupation check ran before every moved_reason branch, so it
     answered first and the spouse branch was never reached. The ordering
     was deliberate and its reasoning was sound for a STUDENT - "a student
     who moved for a spouse's job is still a student, and asking them for
     their husband's office when they need to be near a campus would be
     the wrong question". It does not hold for a professional who moved
     for someone else: this question exists to decide WHERE THEY SHOULD
     LIVE ("Ally keeps the areas near it in mind"), and what anchors that
     household is the wife's workplace. He may not have an office here at
     all - her job is why they came. */

  test("a professional who moved for a spouse's job is asked about the SPOUSE", () => {
    const a = { ...NO_PLACE, occupation: "Working professional", moved_reason: "transfer" };
    const q = wording(a);
    assert.match(q, /your spouse/i, `got: ${q}`);
    assert.ok(!/Since you are a professional/.test(q),
      "his own office is not what anchors this move");
  });

  test("the same when the reason is spelled out rather than coded", () => {
    const a = { ...NO_PLACE, occupation: "Working professional", moved_reason: "I moved for my spouse's job" };
    assert.match(wording(a), /your spouse/i);
  });

  test("a named person outranks the spouse chip and the occupation both", () => {
    const a = { ...NO_PLACE, occupation: "Freelancer", moved_reason: "close_other", moved_for_who: "my father" };
    const q = wording(a);
    assert.match(q, /father/i, `got: ${q}`);
    assert.ok(!/Since you are a professional/.test(q));
  });

  test("treatment still outranks everything below the campus", () => {
    const a = { ...NO_PLACE, occupation: "Working professional", moved_reason: "medical" };
    assert.match(wording(a), /hospital or clinic/i);
  });

  test("A STUDENT STILL WINS - the campus anchors them whatever else is true", () => {
    const a = { ...NO_PLACE, occupation: "Student", moved_reason: "transfer" };
    assert.match(wording(a), /you are a student/i,
      "the 2026-12-13 rule that made occupation first in the first place");
  });

  test("and a professional who moved for their OWN job is still asked about theirs", () => {
    const a = { ...NO_PLACE, occupation: "Working professional", moved_reason: "job" };
    assert.equal(wording(a), PRO);
  });

  test("a homemaker who moved for a spouse's job is unchanged", () => {
    const a = { ...NO_PLACE, occupation: "Homemaker", moved_reason: "transfer" };
    assert.match(wording(a), /your spouse/i);
  });
});
