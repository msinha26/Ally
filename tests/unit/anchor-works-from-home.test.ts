/* PM report 2026-12-20, verbatim:

     "Read this question - Since you are a student, what is your
      college/university name and address in Mahe? Mandatory ... user had
      said -- 4. For work, I (professional, student, homemaker) ...student.
      I am doing home schooling --- Hence, this question should not be
      prompted if user is doing home school OR IF USER IS PROFESSIONAL /
      WORKING PERSON BUT WORKS FROM HOME ONLY"

   A MANDATORY question asking for an address that does not exist. It
   could not be answered and could not be skipped: validSkips refuses
   mandatory keys by design, so the AI review had no way out either.

   The fix is a closed-set question of its own - anchor_goes_out - asked
   only of the people whose OWN campus or office was about to be asked
   for, whose answer gates both anchor_address and the 10 km question
   after it. The PM's own 2026-12-14 taxonomy already said "remote work
   for a while -> nothing"; the two occupation chips were overriding it.

   Run: node --test tests/unit/anchor-works-from-home.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { applicableFor, chipsOf, questionByKey, noFixedPlace, storedAsOption, MULTI_SEP, type Answers }
  from "../../src/frontend/lib/onboarding.ts";

const keys = (a: Answers) => applicableFor(a).map((q) => q.key);
const asks = (a: Answers, key: string) => keys(a).includes(key);

/** A newcomer still without a long term place - the only state in which
    any of the three anchor questions is asked at all. */
const looking = (extra: Answers): Answers => ({ city: "Mahe", has_place: "Not yet", ...extra });

const HOME_SCHOOLED = looking({ occupation: "Student", anchor_goes_out: "I study from home" });
const REMOTE = looking({ occupation: "Working professional", anchor_goes_out: "I work from home" });

describe("THE REPORTED CASE: a home-schooled student is not asked for a campus", () => {
  test("the college address question is gone, mandatory or not", () => {
    assert.ok(!asks(HOME_SCHOOLED, "anchor_address"),
      "there is no college/university in Mahe to name");
    assert.equal(questionByKey("anchor_address")!.mandatory, true,
      "and it is still mandatory for everyone it IS asked of - this is applicability, not a downgrade");
  });

  test("nor the 10 km commute question, which names the same absent place", () => {
    assert.ok(!asks(HOME_SCHOOLED, "anchor_nearer"),
      "\"would you prefer staying near your college?\" is the same wrong question");
  });

  test("a student who does go to a campus is asked both, exactly as before", () => {
    const campus = looking({ occupation: "Student", anchor_goes_out: "I go to a campus or institute" });
    assert.ok(asks(campus, "anchor_address"));
    assert.ok(asks(campus, "anchor_nearer"));
  });
});

describe("the working person who works from home only", () => {
  test("no office address is asked of a fully remote professional", () => {
    assert.ok(!asks(REMOTE, "anchor_address"));
    assert.ok(!asks(REMOTE, "anchor_nearer"));
  });

  test("a freelancer who works from home is the same case", () => {
    assert.ok(!asks(looking({ occupation: "Freelancer", anchor_goes_out: "I work from home" }),
      "anchor_address"));
  });

  /* PM 2026-12-20: "frelancer may r may not work from office". Both halves
     of that matter. The question must not PRESUME an office - a freelancer
     may work from a co-working desk, from clients' places, from cafes or
     from home - and "no fixed place" has to be an answer in its own right,
     not something a person reaches by calling cafes "home". */
  test("a freelancer IS asked, and the question presumes no office", () => {
    const f = looking({ occupation: "Freelancer" });
    assert.ok(asks(f, "anchor_goes_out"));
    assert.equal(questionByKey("anchor_goes_out")!.promptFor!(f),
      "Where does your work usually happen in Mahe?",
      "not \"do you go to an office\" - they may not have one");
  });

  test("the freelancer's answers, no-fixed-place among them", () => {
    assert.deepEqual(
      questionByKey("anchor_goes_out")!.optionsFor!(looking({ occupation: "Freelancer" })),
      ["I work from an office or co-working space",
       "Some days out, some at home",
       "I work from home",
       "No fixed place - cafes, clients' places",
       /* 2026-12-21: and one for somebody still looking - see below. */
       "I don't have one here yet"]);
  });

  test("NO FIXED PLACE removes the address, the same as from home", () => {
    const a = looking({ occupation: "Freelancer",
      anchor_goes_out: "No fixed place - cafes, clients' places" });
    assert.ok(!asks(a, "anchor_address"), "there is no one address to give");
    assert.ok(!asks(a, "anchor_nearer"), "and nothing to measure 10 km from");
  });

  test("but a freelancer WITH an office or co-working desk is asked for it", () => {
    const a = looking({ occupation: "Freelancer",
      anchor_goes_out: "I work from an office or co-working space" });
    assert.ok(asks(a, "anchor_address"), "a co-working desk is a place to be near");
    assert.ok(asks(a, "anchor_nearer"));
  });

  test("HYBRID IS NOT FROM HOME: some days out still means a place to be near", () => {
    const hybrid = looking({
      occupation: "Working professional",
      anchor_goes_out: "Some days at the office, some at home",
    });
    assert.ok(asks(hybrid, "anchor_address"), "three days a week is still a commute");
    assert.ok(asks(hybrid, "anchor_nearer"));
  });
});

describe("whose place is being asked for decides whether the question applies", () => {
  test("a spouse's office is still asked for, whatever HE does at home", () => {
    /* PM 2026-12-20 earlier the same day: the question exists to decide
       WHERE THE HOUSEHOLD SHOULD LIVE, and her job is why they came. His
       working from home does not move her office. */
    const a = looking({
      occupation: "Working professional",
      moved_reason: "I moved for my spouse's job",
      anchor_goes_out: "I work from home",
    });
    assert.ok(asks(a, "anchor_address"), "her office anchors the household");
    assert.ok(!asks(a, "anchor_goes_out"),
      "and he is never asked whether HE goes out - it decides nothing here");
  });

  test("a named other mover's office likewise", () => {
    const a = looking({
      occupation: "Freelancer", moved_for_who: "my father",
      anchor_goes_out: "I work from home",
    });
    assert.ok(asks(a, "anchor_address"));
  });

  test("but a STUDENT is asked, even when someone else's move brought them", () => {
    /* Student wins, the same order anchor_address's own promptFor uses:
       a student who moved for a spouse's job is still a student, and the
       campus is what they need to be near. */
    const a = looking({ occupation: "Student", moved_reason: "I moved for my spouse's job" });
    assert.ok(asks(a, "anchor_goes_out"), "their own campus is what would be asked for");
    const home = { ...a, anchor_goes_out: "I study from home" };
    assert.ok(!asks(home, "anchor_address"), "and home schooling removes it");
  });

  test("a hospital is never gated on it - treatment is not a commute", () => {
    const a = looking({
      occupation: "Working professional",
      moved_reason: "I moved for medical treatment, mine or someone else's",
      anchor_goes_out: "I work from home",
    });
    assert.ok(asks(a, "anchor_address"), "the hospital address is still wanted");
    assert.ok(!asks(a, "anchor_goes_out"));
  });
});

describe("the new question itself", () => {
  test("it is asked of exactly the people the address question would reach", () => {
    assert.ok(asks(looking({ occupation: "Student" }), "anchor_goes_out"));
    assert.ok(asks(looking({ occupation: "Working professional" }), "anchor_goes_out"));
    assert.ok(asks(looking({ occupation: "Freelancer" }), "anchor_goes_out"));
    assert.ok(asks(looking({ moved_reason: "I moved for a job" }), "anchor_goes_out"),
      "the move reason alone names a workplace too");
  });

  test("and of nobody else - a homemaker is asked none of the three", () => {
    for (const occupation of ["Homemaker", "Retired", "Currently not working"]) {
      const a = looking({ occupation });
      assert.ok(!asks(a, "anchor_goes_out"), `${occupation} has no campus or office`);
      assert.ok(!asks(a, "anchor_address"), `${occupation} was never asked for an address`);
    }
  });

  test("someone who already has a long term place is asked none of the three", () => {
    const settled: Answers = { city: "Mahe", has_place: "Yes", occupation: "Student" };
    for (const k of ["anchor_goes_out", "anchor_address", "anchor_nearer"])
      assert.ok(!asks(settled, k), `${k} has nothing left to measure`);
  });

  test("IT IS MANDATORY, because the question it gates is mandatory", () => {
    /* SUPERSEDED 2026-12-21. It was optional, on the reasoning that
       silence should leave the flow exactly as it was. That reasoning
       was wrong, and the PM reported the consequence: "User was again
       asked this question ---> Since you are a professional, what is
       your office name and address in Bengaluru? Mandatory ... though he
       said he is looking for a job."

       An OPTIONAL gate in front of a MANDATORY question is not a gate.
       Walk past it without answering and anchor_address reads the
       silence as "nothing said about working from home" and demands an
       address there is no way to give - and that screen cannot be
       skipped. Ally has to know whether a place exists before it can
       require the place's address. */
    assert.equal(questionByKey("anchor_goes_out")!.mandatory, true);
    const unanswered = looking({ occupation: "Student" });
    assert.ok(asks(unanswered, "anchor_goes_out"), "and it is asked before the address");
    assert.ok(asks(unanswered, "anchor_address"),
      "the address question still follows - it is the ANSWER that removes it");
  });

  test("it names the campus, or asks neutrally, and the city, never both kinds at once", () => {
    const q = questionByKey("anchor_goes_out")!;
    /* PM 2026-12-27, the acting student: a drama school is neither a
       college nor a university, so the branch asks WHERE, not WHICH
       INSTITUTION - the same correction the office-or-home pair got. */
    assert.equal(q.promptFor!(looking({ occupation: "Student" })),
      "Where does your studying usually happen in Mahe?");
    /* PM 2026-12-27, the dancer: the office-or-home binary presumed a
       desk. Everyone who is not a student is asked WHERE the work
       happens, which has a true answer whatever the work is. */
    assert.equal(q.promptFor!(looking({ occupation: "Working professional" })),
      "Where does your work usually happen in Mahe?");
    assert.ok(!/[{}]/.test(q.promptFor!({})), "and it reads as English with no city known");
  });

  test("the options match the wording the prompt used", () => {
    const q = questionByKey("anchor_goes_out")!;
    assert.deepEqual(q.optionsFor!(looking({ occupation: "Student" })),
      ["I go to a campus or institute",
       "Some days there, some at home",
       "I study from home",
       "No fixed place I travel to",
       "I haven't joined one here yet"]);
    /* PM 2026-12-27: a DANCER who performs on stage was asked "Do you go
       to an office in North Delhi, or do you work from home?". She has
       places she travels to - studios, venues - and not one of them is an
       office or her home, so no answer on the screen was true. The
       office-or-home binary was never the thing being asked: the gate
       only needs to know whether ONE fixed place exists to ask the
       address of. The freelancer's neutral wording - already written for
       exactly this reason (PM 2026-12-20, "frelancer may r may not work
       from office") - is now what everyone who is not a student sees, so
       nurses, teachers across sites, field staff and performers all have
       a true answer. Student keeps its own wording. */
    assert.deepEqual(q.optionsFor!(looking({ occupation: "Working professional" })),
      ["I work from an office or co-working space",
       "Some days out, some at home",
       "I work from home",
       "No fixed place - cafes, clients' places",
       "I don't have one here yet"]);
    assert.equal(q.promptFor!(looking({ occupation: "Working professional" })),
      "Where does your work usually happen in Mahe?",
      "not \"do you go to an office\" - a dancer has neither an office nor a desk at home");
    /* The neutral set is what chipsOf publishes to the AI review's schema. */
    assert.deepEqual(chipsOf("anchor_goes_out"),
      ["I go out to an office or campus", "Some days out, some at home",
       "I work or study from home", "No fixed place I travel to",
       "I don't have one here yet"]);
  });

  test("noFixedPlace reads every wording, and nothing else", () => {
    for (const v of ["I study from home", "I work from home", "I work or study from home",
                     "No fixed place I travel to", "No fixed place - cafes, clients' places"])
      assert.ok(noFixedPlace({ anchor_goes_out: v }), `${v} names no single place`);
    for (const v of ["I go to a campus", "I go to an office", "I go out to an office or campus",
                     "I work from an office or co-working space",
                     "Some days out, some at home", "Some days at the campus, some at home",
                     "Some days at the office, some at home", ""])
      assert.ok(!noFixedPlace({ anchor_goes_out: v }), `${v} names a place`);
    assert.ok(!noFixedPlace({}), "unanswered is not an answer");
  });
});

describe("a student who picked more than one chip (the chips are exclusive, the store is not)", () => {
  test("Student still wins, and home schooling still removes the address", () => {
    const a = looking({
      occupation: ["Working professional", "Student"].join(MULTI_SEP),
      anchor_goes_out: "I study from home",
    });
    assert.ok(!asks(a, "anchor_address"));
  });
});

/* The AI review's side of it: "I am doing home schooling" was said in Tell
   Me About Yourself, so the screen should not need asking at all. It
   cannot come through skip_questions - anchor_address is mandatory and
   validSkips refuses mandatory keys - so it arrives as a PINNED FIELD. */
describe("the review pins it from Tell Me About Yourself", () => {
  const read = async (raw: unknown, said: string) => {
    const { sanitizeExtracted } = await import("../../src/frontend/lib/clarify.ts");
    return sanitizeExtracted(raw, {}, said);
  };

  test("the reported sentence pins from-home, with its own words as grounds", async () => {
    const said = "For work, I am a student. I am doing home schooling.";
    const out = await read(
      { anchor_goes_out: "I work or study from home", anchor_goes_out_grounds: ["doing home schooling"] },
      said);
    assert.equal(out.anchor_goes_out, "I work or study from home");
    assert.ok(noFixedPlace(out as Answers), "and the flow reads it as from home");
  });

  test("UNGROUNDED FROM-HOME IS DROPPED: it removes a question, so it must be quoted", async () => {
    /* The same discipline occupation_grounds enforces, for the same
       reason - an inference here costs a commuter their office address. */
    const out = await read({ anchor_goes_out: "I work or study from home" },
      "I am a product manager and I just moved from Patna.");
    assert.equal(out.anchor_goes_out, undefined, "no quote, no removal");
  });

  test("a quote that is not in the answer is not a quote", async () => {
    const out = await read(
      { anchor_goes_out: "I work or study from home", anchor_goes_out_grounds: ["I work remotely"] },
      "I am a product manager and I just moved from Patna.");
    assert.equal(out.anchor_goes_out, undefined);
  });

  test("a GOES-OUT reading needs no quote - it changes nothing in the flow", async () => {
    const out = await read({ anchor_goes_out: "I go out to an office or campus" },
      "I am a product manager and I just moved from Patna.");
    assert.equal(out.anchor_goes_out, "I go out to an office or campus");
  });

  test("anything outside the three chips is dropped, never guessed", async () => {
    for (const v of ["remote", "wfh", "hybrid-ish", ""]) {
      const out = await read({ anchor_goes_out: v, anchor_goes_out_grounds: ["x"] }, "said x");
      assert.equal(out.anchor_goes_out, undefined, `"${v}" is not one of the chips`);
    }
  });

  test("an answer the person already gave on the screen is never overwritten", async () => {
    const { sanitizeExtracted } = await import("../../src/frontend/lib/clarify.ts");
    const out = sanitizeExtracted(
      { anchor_goes_out: "I work or study from home", anchor_goes_out_grounds: ["from home"] },
      { anchor_goes_out: "I go out to an office or campus" },
      "I work from home");
    assert.equal(out.anchor_goes_out, undefined, "their own tap wins");
  });
});

/* PM report 2026-12-21, reading the same person's answers:

     "User said - I am looking to find a job here. Yet, the question
      asked to the user later on was -> Where does your work usually
      happen in Bengaluru?"

   Every option on that screen assumed the job already existed - an
   office, a co-working desk, home, no fixed place - and somebody who has
   moved to a city TO LOOK FOR WORK can answer none of them. It is the
   commonest reason there is to move. The same hole applied to a student
   who has not joined anywhere yet. */
describe("somebody who has no workplace here YET", () => {
  const job = (occupation: string, answer: string) =>
    looking({ occupation, moved_reason: "I moved for a job", anchor_goes_out: answer });

  test("THE REPORTED CASE: no address is asked of someone still job-hunting", () => {
    const a = job("Freelancer", "I don't have one here yet");
    assert.ok(!asks(a, "anchor_address"), "there is no office in Bengaluru to name");
    assert.ok(!asks(a, "anchor_nearer"), "and nothing to measure 10 km from");
  });

  test("the option is on the screen for everyone the question reaches", () => {
    const q = questionByKey("anchor_goes_out")!;
    assert.ok(q.optionsFor!(looking({ occupation: "Working professional" }))
      .includes("I don't have one here yet"));
    assert.ok(q.optionsFor!(looking({ occupation: "Freelancer" }))
      .includes("I don't have one here yet"));
    assert.ok(q.optionsFor!(looking({ occupation: "Student" }))
      .includes("I haven't joined one here yet"), "a student may not have joined yet either");
    assert.ok(chipsOf("anchor_goes_out").includes("I don't have one here yet"),
      "and the AI review can pin it from what they already said");
  });

  test("both wordings mean there is nothing to travel to", () => {
    assert.ok(noFixedPlace({ anchor_goes_out: "I don't have one here yet" }));
    assert.ok(noFixedPlace({ anchor_goes_out: "I haven't joined one here yet" }));
  });

  test("the help line says so, so the answer does not look like a dead end", () => {
    /* PM 2026-12-27: the help line used to enumerate "campus, office or
       home" - the same three-place assumption the question itself has
       dropped. It says WHEREVER THE DAY HAPPENS now, so it is still true
       for an acting student and a dancer. The intent pinned here (PM
       2026-12-23) is unchanged: the line must align with the question. */
    assert.match(questionByKey("anchor_goes_out")!.help!,
      /wherever your day actually happens/i, "the help line aligns with the question asked");
    assert.doesNotMatch(questionByKey("anchor_goes_out")!.help!, /campus, office or home/i);
    assert.match(questionByKey("anchor_goes_out")!.help!,
      /does not ask for an address/i);
  });

  test("and somebody who DOES have a job here is asked for it, as before", () => {
    const a = job("Working professional", "I go to an office");
    assert.ok(asks(a, "anchor_address"));
    assert.ok(asks(a, "anchor_nearer"));
  });
});

/* PM report 2026-12-21, the THIRD time this question was reported:

     1. User said --->>> I moved or will move to Bengaluru because
        ...I am looking to find a job or start something of my own
     2. Question prompted to user --->>> Since you are a professional,
        what is your office name and address in Bengaluru? Mandatory

   The fix earlier the same day made it WORSE, and the shape of that is
   worth keeping. `job_search` was taught to asksOwnPlace, which removed
   the GATE question - and anchor_address then fell straight through
   asksOwnPlace's early return to `hasOwnAnchor`, which is true for
   anybody whose occupation chip says Freelancer or Working
   professional. So the address was demanded exactly as before, and the
   one answer that could have removed it - "I don't have one here yet",
   which lives on the gate - was no longer on the screen at all.

   An occupation chip says what somebody DOES. It does not say they have
   a workplace in this city. All three anchor questions read one
   predicate now, so they cannot drift apart again. */
describe("somebody who moved HERE TO LOOK for work is asked for no workplace", () => {
  const hunting = (occupation: string, moved_reason = "job_search") =>
    looking({ occupation, moved_reason });

  test("THE REPORTED CASE: a freelancer job-hunting is asked none of the three", () => {
    const a = hunting("Freelancer");
    for (const k of ["anchor_goes_out", "anchor_address", "anchor_nearer"])
      assert.ok(!asks(a, k), `${k} was asked of someone with no workplace here`);
  });

  test("and a working professional job-hunting likewise", () => {
    for (const k of ["anchor_goes_out", "anchor_address", "anchor_nearer"])
      assert.ok(!asks(hunting("Working professional"), k), k);
  });

  test("THE REGRESSION ITSELF: hasOwnAnchor must not re-open the address", () => {
    /* This is the line that kept asking. Freelancer and Working
       professional are precisely the two chips hasOwnAnchor returns true
       for, which is why they are the two tested above - and why the
       predicate is read BEFORE it. */
    const a = hunting("Freelancer");
    assert.ok(!asks(a, "anchor_address"),
      "an occupation chip is not a workplace in this city");
  });

  test("the stored CHIP works as well as the code - both forms reach it", () => {
    const chip = hunting("Freelancer", "I moved to look for work or start something of my own");
    assert.ok(!asks(chip, "anchor_address"));
    assert.ok(!asks(hunting("Freelancer", "I moved to look for work"), "anchor_address"),
      "the shorter wording is stored on answers given before it was widened");
  });

  test("STARTING SOMETHING OF THEIR OWN is the same case - no address yet", () => {
    assert.ok(questionByKey("moved_reason")!.options!
      .includes("I moved to look for work or start something of my own"),
      "the chip says both halves, in the PM's own words");
  });

  test("a STUDENT who is also job-hunting still has a campus", () => {
    const a = hunting("Student");
    assert.ok(asks(a, "anchor_goes_out"), "they can still say they study from home");
    assert.ok(asks(a, "anchor_address"), "a campus has an address even when a job does not");
  });

  test("and somebody who moved FOR a job - one that exists - is asked, as before", () => {
    const a = looking({ occupation: "Working professional", moved_reason: "job",
      anchor_goes_out: "I go to an office" });
    assert.ok(asks(a, "anchor_address"));
    assert.ok(asks(a, "anchor_nearer"));
  });
});

/* PM 2026-12-27, the second half of the dancer's screen: it showed FIVE
   chips, two of them saying the same thing - "I work from home" and "I
   work or study from home", the latter selected.

   The two vocabularies are deliberate: chipsOf publishes the NEUTRAL set
   to the AI review's schema, while the screen shows wording tailored to
   the person. What was missing is the translation between them. The
   review can only answer in neutral words, the screen never offers those
   words, and OnboardingFlow appends any chosen value that is not in the
   list as an extra chip - so EVERY pinned answer here became a duplicate,
   not just hers.

   storedAsOption now maps the neutral answer onto the equivalent chip the
   screen is actually showing. */
describe("a pinned neutral answer lights a chip the screen really shows", () => {
  const q = questionByKey("anchor_goes_out")!;
  const shown = (a: Answers) => q.optionsFor!(a);

  for (const occupation of ["Working professional", "Freelancer", "Student"]) {
    test(`every neutral value maps onto a shown chip - ${occupation}`, () => {
      const a = looking({ occupation });
      for (const neutral of chipsOf("anchor_goes_out")) {
        const chip = storedAsOption("anchor_goes_out", neutral, a);
        assert.ok(shown(a).includes(chip),
          `"${neutral}" maps to "${chip}", which ${occupation} is never shown`);
      }
    });

    test(`the mapping keeps the MEANING - ${occupation}`, () => {
      const a = looking({ occupation });
      for (const neutral of chipsOf("anchor_goes_out")) {
        const chip = storedAsOption("anchor_goes_out", neutral, a);
        assert.equal(noFixedPlace({ anchor_goes_out: chip }),
          noFixedPlace({ anchor_goes_out: neutral }),
          `"${neutral}" -> "${chip}" changed whether an address is asked for`);
      }
    });
  }

  test("a value already on the screen is left alone", () => {
    const a = looking({ occupation: "Student" });
    assert.equal(storedAsOption("anchor_goes_out", "I go to a campus or institute", a),
      "I go to a campus or institute");
  });

  test("without answers it is a no-op, so existing callers are unchanged", () => {
    assert.equal(storedAsOption("anchor_goes_out", "I work or study from home"),
      "I work or study from home");
  });
});
