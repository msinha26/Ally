/* Onboarding flow: ordering, mandatory questions, branching, and the coverage
 * rule that stops Ally asking twice.
 *
 * Run: node --test tests/unit/onboarding.test.ts
 */

import { test, describe } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

import {
  ABOUT_YOU_CHIPS, IS_NEW_NO, IS_NEW_YES, isRealPlace, MANDATORY_KEYS, MOVE_FROM_OPTIONS, MOVE_FROM_STATES, NOT_ARRIVED_YET, PERSONALITY_TYPES,
  MULTI_SEP, QUESTIONS, applicableFor, citiesInState, cityOfPlace, joinedMulti, questionByKey, samePlaceCity, screenFlow,
  LOOKING_FOR_THEMES,
  type Answers,
} from "../../src/frontend/lib/onboarding.ts";
import { CITY_OPTIONS, STATES_COVERED, registryCitiesInState, stateOfCity } from "../../src/frontend/lib/cities.ts";
/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the area names a free-text answer may pin are the
   ACTIVE city's RUNTIME areas now, so Bengaluru's list is warmed here
   the same way the app warms it. */
import * as areas from "../../src/frontend/lib/areas.ts";
areas.setAreaFetcherForTests(async () => []);
await areas.getAreas();

const keys = (a: Answers) => applicableFor(a).map((q) => q.key);
const newcomer: Answers = { is_new: IS_NEW_YES };
const settled: Answers = { is_new: IS_NEW_NO };

/* ------------------------------------------------------------- ordering --- */

describe("question order", () => {
  test("name is first", () => {
    assert.equal(QUESTIONS[0].key, "name");
  });

  test("the destination city comes after the name, gender and age group", () => {
    /* SHIFTED 2026-12-13, PM: gender and age group are asked before Tell
       Me About Yourself now, so every index after the name moves by two.
       The RULE this test defends is unchanged - these questions open
       onboarding, in this order. */
    assert.deepEqual(QUESTIONS.slice(0, 4).map((q) => q.key),
      ["name", "gender", "age_band", "city"]);
    assert.equal(QUESTIONS[3].key, "city");
    assert.deepEqual(questionByKey("city")!.options, CITY_OPTIONS);
  });

  /* PM sequence 2026-12-04, verbatim list: name, city, moved_from,
     is_new, arrived_on, about_you, has_place, home_area, looking_for...
     The move-from card comes THIRD now, before the new-or-settled
     question, and is_new is asked about the city the person just named:
     "Are you new to the {city name that user provided earlier}?". */
  test("the move-from card is THIRD, the new-or-settled question FOURTH (PM sequence 2026-12-04)", () => {
    assert.equal(QUESTIONS[4].key, "moved_from");
    /* PM 2026-12-20: the native place is asked directly after it, so the
       two place questions sit together, and is_new follows them. */
    assert.equal(QUESTIONS[5].key, "native_place");
    assert.equal(QUESTIONS[6].key, "is_new");
  });

  test("is_new says the city back, and only arrived_on still depends on it", () => {
    const q = questionByKey("is_new")!;
    assert.equal(q.promptFor?.({ city: "Pune" } as never), "Are you new to Pune?");
    assert.equal(q.promptFor?.({} as never), "Are you new to the city?");
    /* PM sequence 2026-12-04: moved_from is asked of everyone, before
       is_new, so nothing but arrived_on (whose options depend on the
       answer) comes after it by need. */
    const order = QUESTIONS.map((x) => x.key);
    const isNewAt = order.indexOf("is_new");
    assert.ok(order.indexOf("arrived_on") > isNewAt, "arrived_on must come after is_new");
  });

  test("tell us about yourself comes immediately after the basics block", () => {
    const order = keys(newcomer);
    const i = order.indexOf("about_you");
    assert.equal(order[i - 1], "arrived_on", "it follows the arrival question");
    /* +2 since 2026-12-13 (gender and age group), +1 since 2026-12-20
       (the native place, asked just after where they moved from). */
    assert.equal(i, 8,
      "name, gender, age group, city, moved_from, native_place, is_new, arrived_on, then about_you");
  });

  test("it is asked exactly once", () => {
    assert.equal(QUESTIONS.filter((q) => q.key === "about_you").length, 1);
  });

  test("every question whose answer is read later comes after it is set", () => {
    const order = QUESTIONS.map((q) => q.key);
    assert.ok(order.indexOf("about_you") < order.indexOf("weekends"));
    /* The exact-work prompt is no longer a question of its own: it is the
       occupation question's own detail (PM report 2026-12-04, verbatim:
       'Why is "what exactly do you do shown" when user said in previoys
       screen she is a house wife'). */
    assert.ok(!QUESTIONS.some((q) => q.key === "profession"), "no standalone exact-work screen");
  });
});

/* ------------------------------------------------- the screens walked (2026-12-03) --- */

describe("the destination state and city are ASKED, on their own screen (PM rule 2026-12-04)", () => {
  const screens = (a: Answers, skip: Record<string, boolean> = {}) =>
    screenFlow(a, skip).map((q) => q.key);

  /* PM rule 2026-12-04, verbatim: "PLS ASK destination state and city
     and only show areas on the selected destination city. DO NOT ASSUME
     DESTINATION CITY TO BE BENGALURU". The destination city no longer
     rides the move-from card: it has its own screen, second in the flow,
     for everyone - and it is never filled in from a default. */
  test("the move-from question carries nothing alongside any more", () => {
    assert.equal(questionByKey("moved_from")!.asksAlongside, undefined);
  });

  test("every person is ASKED the destination city on its own screen, newcomer and settled alike", () => {
    for (const a of [newcomer, settled]) {
      const order = screens(a);
      assert.equal(order.indexOf("city"), 3, "name, gender, age group, then the destination");
      assert.equal(order.indexOf("moved_from"), 4, "then the move-from card (PM sequence 2026-12-04)");
    }
  });

  test("a move the AI review skipped removes only the move screen, never the city", () => {
    const order = screens(newcomer, { moved_from: true });
    assert.ok(!order.includes("moved_from"), "skipped, so no move screen");
    assert.equal(order.indexOf("city"), 3, "the destination is still asked on its own screen");
  });

  test("a stored city answer hydrates its screen - the destination is asked, never assumed", () => {
    /* "DO NOT ASSUME DESTINATION CITY TO BE BENGALURU": the screen is
       shown, with the stored answer rehydrated into the cascade - the
       city always comes from the person's own pick, never a default. */
    const order = screens({ ...newcomer, city: "Pune" });
    assert.ok(order.includes("city"), "the city screen is in the flow");
    assert.equal(questionByKey("city")!.mandatory, true);
  });

  test("the areas question comes after the destination city, so its list is the person's own pick", () => {
    const order = QUESTIONS.map((q) => q.key);
    assert.ok(order.indexOf("city") < order.indexOf("home_area"), "city is asked first");
  });

  test("the destination city is a STATE-CITY cascade, not a flat list (PM request 2026-12-03)", () => {
    assert.equal(questionByKey("city")!.type, "state-city");
  });

  test("every registry city has a state, and the state list is derived, never typed in", () => {
    assert.deepEqual(
      STATES_COVERED,
      ["Karnataka", "Maharashtra", "Delhi", "Telangana", "Tamil Nadu", "West Bengal", "Gujarat",
       "Haryana", "Uttar Pradesh", "Rajasthan", "Kerala", "Madhya Pradesh", "Punjab", "Chandigarh",
       "Uttarakhand", "Himachal Pradesh", "Jammu and Kashmir", "Odisha", "Bihar", "Jharkhand",
       "Chhattisgarh", "Assam", "Goa", "Andhra Pradesh"],
      "registry order, deduplicated",
    );
    /* Maharashtra is listed once and carries all three of its cities. */
    assert.ok(STATES_COVERED.filter((s) => s === "Maharashtra").length === 1);
  });

  test("picking a state shows only that state's cities", () => {
    assert.deepEqual(registryCitiesInState("Maharashtra"), ["Mumbai", "Pune", "Nagpur"]);
    assert.deepEqual(registryCitiesInState("Karnataka"), ["Bengaluru"]);
    assert.deepEqual(registryCitiesInState("Narnia"), [], "an unknown state has no cities to show");
  });

  test("a stored city rehydrates its state, so coming back never re-asks the state", () => {
    assert.equal(stateOfCity("Bengaluru"), "Karnataka");
    assert.equal(stateOfCity("Pune"), "Maharashtra");
    assert.equal(stateOfCity("Atlantis"), null, "an unknown city grounds no state");
    /* A registry city outside the original seven works end to end. */
    assert.equal(stateOfCity("Lucknow"), "Uttar Pradesh");
    assert.ok(registryCitiesInState("Kerala").includes("Kochi"));
  });

  test("the stored answer is still the city name - the state is the road, not a second answer", () => {
    /* What the question may store is exactly the validated city list. */
    assert.deepEqual(questionByKey("city")!.options, CITY_OPTIONS);
  });

  test("the destination city and the move-from are both mandatory, each on its own screen (PM rule 2026-12-04)", () => {
    assert.equal(questionByKey("city")!.mandatory, true);
    assert.equal(questionByKey("moved_from")!.mandatory, true);
  });
});

/* ------------------------------------------------------------ mandatory --- */

describe("the mandatory questions", () => {
  test("exactly eleven, and they are the right eleven", () => {
    /* GREW BY TWO on 2026-12-13, PM: "Mandatorily ask question to user
       -->>> Have you found a long term place to stay in
       {settle_in_city_name} yet?" and "... What areas in
       {settle_in_city_name} are you planning to stay at?? ... ONLY IF
       USER SAYS THAT HE HAS NOT FOUND A LONG TERM PLACE TO STAY YET."

       home_area being mandatory cannot trap anyone: applicableFor keeps
       it out of the flow entirely for someone who HAS a place, so it is
       only ever required of the people it is asked of. */
    /* anchor_address joined them on 2026-12-13 too: "IF USER IS STUDENT
       -> MANDATORILY ASK ..." and the same for a working professional and
       for a spouse's move. Like home_area, it is only ever required of
       the people it is actually asked of - applicableFor keeps it out of
       the flow for anyone who already has a place. */
    /* anchor_goes_out joined on 2026-12-21, for the reason anchor_address
       is on this list at all. PM: "User was again asked this question
       ---> Since you are a professional, what is your office name and
       address in Bengaluru? Mandatory ... though he said he is looking
       for a job." An OPTIONAL gate in front of a MANDATORY question is
       not a gate - walked past in silence, anchor_address demanded an
       address he had no way to give. Like the two above it, it is only
       ever required of the people it is actually asked of. */
    assert.deepEqual(
      MANDATORY_KEYS,
      ["name", "city", "moved_from", "is_new", "arrived_on", "about_you",
       "has_place", "anchor_goes_out", "home_area", "anchor_address", "looking_for"],
    );
  });

  test("the two new ones name the city, so the wrong one cannot be answered about", () => {
    const a = { city: "Mamit", has_place: "Not yet" } as never;
    const place = QUESTIONS.find((q) => q.key === "has_place")!;
    const area = QUESTIONS.find((q) => q.key === "home_area")!;
    assert.equal(place.promptFor!(a),
      "Have you found a long term place to stay in Mamit yet?");
    assert.equal(area.promptFor!(a),
      "What areas in Mamit are you planning to stay at?");
    /* Someone who kept a flat in the city they LEFT reads the unnamed
       version as being about that one, and answers Yes. */
    assert.equal(place.promptFor!({} as never),
      "Have you found a long term place to stay yet?", "and it reads as English with no city");
  });

  test("the areas question is asked ONLY of someone without a place", () => {
    const asked = (a: Record<string, string>) =>
      applicableFor(a as never).some((q) => q.key === "home_area");
    assert.equal(asked({ has_place: "Yes" }), false, "they already have one");
    assert.equal(asked({ has_place: "Not yet" }), true);
    assert.equal(asked({ has_place: "Staying somewhere temporary" }), true,
      "temporary is not long term");
  });

  test("they all come before the preference questions (PM sequence 2026-12-04)", () => {
    /* The sequence interleaves the optional has_place and home_area
       cards between about_you and looking_for, so "first seven screens"
       no longer holds; the mandatory seven still all precede the
       preference tail. */
    const order = keys(newcomer);
    const firstPreference = order.indexOf("spend_max");
    for (const k of MANDATORY_KEYS) {
      assert.ok(order.indexOf(k) < firstPreference, `${k} comes before the preference questions`);
    }
  });

  test("tell us about yourself is mandatory, and is the ninth", () => {
    assert.equal(questionByKey("about_you")!.mandatory, true);
    /* +2 since 2026-12-13 (gender and age group), +1 since 2026-12-20
       (the native place, asked just after where they moved from). */
    assert.equal(keys(newcomer).indexOf("about_you"), 8);
  });

  test("it sits in the same place for everyone (no branch rules)", () => {
    /* PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER" */
    assert.equal(keys(settled).indexOf("about_you"), 8, "no branch rule shifts anyone's flow");
  });

  test("everything else is skippable", () => {
    const optional = QUESTIONS.filter((q) => !q.mandatory);
    assert.ok(optional.length > 14);
    for (const q of optional) assert.notEqual(q.mandatory, true);
  });

  test("where did you move from is mandatory, and shown to everyone", () => {
    /* PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER": the settled-only branch rule is gone. The AI review may skip it
       for someone it reads as a settled local; no rule does. */
    const q = questionByKey("moved_from")!;
    assert.equal(q.mandatory, true);
    assert.ok(keys(newcomer).includes("moved_from"));
    assert.ok(keys(settled).includes("moved_from"), "a settled person is asked it too");
  });

  test("when did you arrive is asked of BOTH, and is mandatory", () => {
    const q = questionByKey("arrived_on")!;
    assert.equal(q.mandatory, true);
    assert.ok(keys(newcomer).includes("arrived_on"));
    assert.ok(keys(settled).includes("arrived_on"));
  });

  test("the arrival options suit who is answering", () => {
    const q = questionByKey("arrived_on")!;
    const forNew = q.optionsFor!(newcomer);
    const forSettled = q.optionsFor!(settled);
    assert.ok(forNew.includes("This week"));
    assert.ok(!forSettled.includes("This week"), "'this week' is a strange answer after five years");
    /* The planning-a-move option (PM request 2026-12-03): offered to someone
       NEW only - it is the one answer that must never become a date. */
    assert.ok(forNew.includes(NOT_ARRIVED_YET), "a newcomer can still be on the train");
    assert.ok(!forSettled.includes(NOT_ARRIVED_YET), "'not arrived yet' after five years is not an answer");
    assert.ok(forSettled.some((o) => /years/.test(o)));
  });
});

/* ------------------------------------------------------------ branching --- */

/* ------------------------------------------------------------ branching ---
   PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER": the new-or-settled branch rules are gone. Everyone walks the same
   catalogue; only the AI review's skip list removes a question. */
describe("no deterministic branching: everyone walks the same flow", () => {
  test("home_area is asked only when a long term place was not found (PM sequence 2026-12-04)", () => {
    /* PM sequence 2026-12-04, verbatim: home_area is asked "only of
       user says earlier that he has not found a long term place to
       stay". This is the PM's own explicit branch, quoted in the
       code; every other question applies to everyone. */
    assert.ok(keys({ ...newcomer, has_place: "Not yet" }).includes("home_area"));
    assert.ok(keys({ ...newcomer, has_place: "Staying somewhere temporary" }).includes("home_area"));
    assert.ok(!keys({ ...newcomer, has_place: "Yes" }).includes("home_area"));
  });

  test("a settled person is asked the newcomer questions too", () => {
    const k = keys(settled);
    for (const ask of ["moved_from", "has_place", "moved_reason", "stay_length", "moved_with"]) {
      assert.ok(k.includes(ask), `${ask} keeps its place - no rule hides it`);
    }
  });

  test("a newcomer is asked the settled questions too", () => {
    const k = keys(newcomer);
    assert.ok(k.includes("helper_role"), "the help line already lets them answer for later");
  });

  test("the flow is IDENTICAL for a newcomer and a settled local", () => {
    assert.deepEqual(keys(settled), keys(newcomer), "nothing about the answers decides which question shows");
  });

  test("the AI review's skip list is the only thing that removes a question", () => {
    const skipped = screenFlow(newcomer, { moved_with: true, helper_role: true }).map((q) => q.key);
    assert.ok(!skipped.includes("moved_with"));
    assert.ok(!skipped.includes("helper_role"));
    assert.ok(skipped.includes("stay_length"), "an unnamed question keeps its place");
  });

  test("there is no housing budget question: Ally does not ask rent numbers", () => {
    assert.ok(!QUESTIONS.some((x) => x.key === "housing_budget"));
  });

  test("what exactly you do is the occupation screen's own detail, never a standalone screen", () => {
    /* PM report 2026-12-04, verbatim: 'Why is "what exactly do you do shown"
       when user said in previoys screen she is a house wife' (screenshots
       "Screenshot 2026-12-04 at 6.07.21 PM.png", "Screenshot 2026-12-04
       at 6.07.27 PM.png"). The exact-work prompt rides the occupation
       screen and shows only for a working pick; a homemaker-only pick
       never sees it anywhere. */
    const occ = questionByKey("occupation")!;
    assert.ok(Array.isArray(occ.needsDetailWhen));
    assert.deepEqual(occ.needsDetailWhen, ["Working professional", "Freelancer"]);
    assert.equal(occ.detailKey, "profession");
    assert.equal(occ.detailPrompt, "And what exactly do you do?");
    assert.equal(occ.detailHelp, "For example: I work as a product manager.");
    assert.ok(!keys({ ...newcomer, occupation: "Homemaker" }).includes("profession"));
    assert.ok(!keys({ ...newcomer, occupation: "Student" }).includes("profession"));
    assert.ok(!keys({ ...newcomer }).includes("profession"));
    /* The profession FIELD stays: chips, the Profile row and the AI
       review still read it; only the question with its own screen is
       gone (the retired day-place pattern). */
    const chips = ABOUT_YOU_CHIPS.filter((c) => c.key === "occupation" || c.also?.includes("profession"));
    assert.ok(chips.length > 0);
  });
});

/* -------------------------------------------------------- why did you move */

describe("which of these best describes you", () => {
  const q = questionByKey("moved_reason")!;

  test("'Something else' demands a written reason", () => {
    assert.equal(q.needsDetailWhen, "Something else");
    assert.ok(q.detailPrompt && q.detailPrompt.length > 0);
  });

  test("it offers work, a spouse's move, studies, staycation and homemaker before something else", () => {
    /* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 5.59.01
       PM"), verbatim: "User had already sprcified tha she is moving
       because her husband moved" - and no chip fit a spouse's move. The
       list now says a spouse's job outright, so she is never forced into
       "Something else". */
    /* CHANGED 2026-12-14: the first chip says "or my office moved me
       here" too, because a transfer within the same employer asks the
       same question; and two reasons joined the list that had no chip
       at all - freelancing or between jobs, and moving for medical
       treatment. */
    for (const o of [
      "I moved for a job, or my office moved me here", "I moved for my spouse's job",
      "I moved for my studies", "I'm here on a staycation or travelling",
      "I'm freelancing or between jobs right now",
      "I moved for medical treatment, mine or someone else's",
      "I'm a homemaker, not working right now",
    ]) {
      assert.ok(q.options!.includes(o));
      assert.notEqual(q.needsDetailWhen, o);
    }
    assert.equal(q.options!.indexOf("Something else"), q.options!.length - 1, "Something else stays last");
  });

  test("it is asked of everyone (no branch rules)", () => {
    /* PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER" */
    assert.ok(keys(newcomer).includes("moved_reason"));
    assert.ok(keys(settled).includes("moved_reason"), "the isNew branch rule is gone");
  });

  test("it comes before the office question, the stay length and who came", () => {
    const order = keys(newcomer);
    assert.ok(order.indexOf("moved_reason") < order.indexOf("stay_length"));
    assert.ok(order.indexOf("moved_reason") < order.indexOf("moved_with"));
  });
});

/* The day-place question was retired 2026-12-04 ("This question makes
   no sense. Pls remove") because it asked EVERYONE where their day
   happens. PM 2026-12-08 brings the key back, scoped to the move branch,
   verbatim: "Value for Office or value for college needs to be captured.
   If the user mentioned that she / he is moving for her work or his work
   or huband's or wife's work - ask the office name / office address in
   following onboarding question. Similarly if someone as moved for
   study, ask the college name / address in the following onboarding
   questions." The applicableFor branch is the same explicit-instruction
   shape as home_area: a closed set of the six forms a moved_reason answer
   can hold (three chips and their three codes), never a read of free
   text (PM rule 2026-12-04). */
describe("the office-or-college question, back on the move branch (PM 2026-12-08)", () => {
  const q = questionByKey("anchor_address")!;

  test("it now follows the AREAS question, and keeps its own follow-up beside it", () => {
    /* MOVED 2026-12-13, PM: "Ask this question AFTER 'What areas are you
       planning to stay at?'" - so it no longer trails moved_reason. The
       2026-12-09 pairing it must keep is with anchor_nearer, which still
       comes on the very next screen. */
    const order = keys({ moved_reason: "I moved for a job", has_place: "Not yet" });
    assert.equal(order.indexOf("anchor_address"), order.indexOf("home_area") + 1);
    assert.equal(order.indexOf("anchor_nearer"), order.indexOf("anchor_address") + 1);
  });

  test("it applies only when the move is for work (own or spouse's) or studies", () => {
    for (const reason of [
      "I moved for a job", "job",
      "I moved for my spouse's job", "transfer",
      "I moved for my studies", "study",
    ]) {
      assert.ok(keys({ moved_reason: reason }).includes("anchor_address"), reason);
    }
    /* Never of a homemaker, a traveller, a "Something else" - and never
       before moved_reason is answered at all. */
    for (const reason of [
      "I'm here on a staycation or travelling", "I'm a homemaker, not working right now",
      "Something else", "other",
    ]) {
      assert.ok(!keys({ moved_reason: reason }).includes("anchor_address"), reason);
    }
    assert.ok(!keys({}).includes("anchor_address"), "not applicable before the move reason is answered");
  });

  test("the prompt is the PM's own wording per branch (PM 2026-12-09)", () => {
    /* SUPERSEDED: the "Where is the office you moved for?" wordings of
       2026-12-08. PM 2026-12-09, verbatim: "Since the user mentioned in
       "tell me about yourself" that she moved because her husband had to
       move for work, ask in the question - What is your husband's office
       name and address? ... she moved because of HER work, ask -"What is
       your office name and address?", ... she got admission in a college
       in the city, ask - "what is your college ame and adress"?" */
    assert.equal(q.promptFor!({ moved_reason: "I moved for a job" }), "What is your office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "job" }), "What is your office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "I moved for my spouse's job" }), "Since your spouse is a professional, what is your spouse's office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "transfer" }), "Since your spouse is a professional, what is your spouse's office name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "I moved for my studies" }), "What is your college name and address in your new city?");
    assert.equal(q.promptFor!({ moved_reason: "study" }), "What is your college name and address in your new city?");
  });

  test("the answer is the person's own words, not a chip list", () => {
    assert.equal(q.type, "long");
    assert.ok(!q.options, "a name or address is free text; there is no list to pick from");
  });
});

/* ------------------------------------------------------- meeting people --- */

describe("personality types, as many as fit", () => {
  const q = questionByKey("meeting_people")!;

  test("it is a multi-select of personality types, not a scale", () => {
    assert.equal(q.type, "multi");
    for (const o of q.options!) {
      assert.ok(!/^\d$/.test(o), `"${o}" must not be a bare number`);
      assert.match(o, /-/, `each type carries an example: "${o}"`);
    }
  });

  test("the types say something a person would recognise in themselves", () => {
    for (const o of q.options!) {
      assert.match(o, /i /i, `written in the person's own voice: "${o}"`);
    }
  });

  test("'Would you be open to connecting with new people' is gone: the types carry it", () => {
    assert.ok(!QUESTIONS.some((x) => x.key === "open_to_people"));
  });
});

describe("eating preferences", () => {
  const q = questionByKey("food_veg")!;

  test("it is a multi-select, and it asks about food, not just vegetarianism", () => {
    assert.equal(q.type, "multi");
    for (const wanted of ["Veg only", "Eggitarian", "Non-veg, red meat too", "Coffee lover", "Tea lover", "Green tea", "Black coffee"]) {
      assert.ok(q.options!.includes(wanted), `"${wanted}" must be offered`);
    }
  });

  test("cuisines are offered too", () => {
    assert.ok(q.options!.some((o) => /thai|american|mexican|south indian/i.test(o)));
  });
});

describe("money answers are whole rupees", () => {
  test("the spend question takes digits only", () => {
    const q = questionByKey("spend_max")!;
    assert.equal(q.type, "money");
    assert.equal(q.validate!("400"), null);
    assert.equal(q.validate!("1,500"), null, "commas are tolerated, then stored clean");
    for (const bad of ["four hundred", "400.50", "₹400!", "-400"]) {
      assert.ok(q.validate!(bad), `"${bad}" must not pass`);
    }
  });

  test("the old usual-spend question is gone too", () => {
    assert.ok(!QUESTIONS.some((x) => x.key === "usual_spend"));
  });
});

describe("the private and preference questions talk like a person", () => {
  test("the company question takes its tense from the arrival (PM report 2026-12-03)", () => {
    const q = questionByKey("moved_with")!;
    assert.equal(
      q.promptFor!({ arrived_on: NOT_ARRIVED_YET }),
      "Who are you planning to move to the city with?",
    );
    assert.equal(q.promptFor!({ arrived_on: "This week" }), "Did you move alone or with company?");
  });

  test("gender is asked as a question now, age as which group you fall in", () => {
    /* PM sequence 2026-12-04, list item verbatim: "Gender - What is your
       gender?" - the screen asks the question in full. */
    assert.equal(questionByKey("gender")!.prompt, "What is your gender?");
    assert.equal(questionByKey("age_band")!.prompt, "Which age group do you fall in?");
  });

  test("check-ins are a consent question, not a time", () => {
    const q = questionByKey("checkin_ok")!;
    assert.match(q.prompt, /will you be ok/i);
    assert.equal(q.type, "choice");
    assert.ok(!QUESTIONS.some((x) => x.key === "checkin_time"), "the time question is gone");
  });

  test("helper is asked of everyone (no branch rules)", () => {
    /* PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER": the settled-only branch rule is gone; the help line already
       says "you can answer for later". The AI review may skip it for
       someone it reads as newly arrived; no rule does. */
    assert.ok(keys(newcomer).includes("helper_role"));
    assert.ok(keys(settled).includes("helper_role"));
  });

  test("hopes is asked as what will make the stay good", () => {
    assert.equal(
      questionByKey("hopes")!.prompt,
      "What will make your stay comfortable, pleasant and memorable?",
    );
  });
});

/* --------------------------------------------------------- what you dislike */

describe("what you never want suggested", () => {
  const q = questionByKey("absolute_nos")!;

  test("the prompt is about disliking, not about an 'absolute no'", () => {
    assert.match(q.prompt, /dislike/i);
    assert.ok(!/absolute/i.test(q.prompt));
  });

  test("the prompt says Ally will never suggest it", () => {
    assert.match(`${q.prompt} ${q.help}`, /never/i);
  });

  test("the help gives examples to react to", () => {
    assert.match(q.help!, /for example/i);
  });

  test("the key is unchanged, so the hard filter still receives it", () => {
    assert.equal(q.key, "absolute_nos");
  });
});

/* -------------------------------------------------------------- coverage -- */

/* PM rule 2026-12-04 ("REMOVE DETERMINISTIC LAYER DURING ONBOARDING. NO
   DETERMINISTIC RULES SHOULD BE FLLOWED IN ANALYSING CUSTOMER INPUT. NO
   DETERMINISTIC RULE SHOYLD BE FOLLOWED IN SUGGESTING NEXT OR LATER
   QUESTIONS"): the coverage rule is gone. Nothing a keyword rule reads
   out of the rich answer skips a question any more; the AI review of the
   answer (/api/clarify) is the only thing that may, by naming a key. */
describe("no deterministic coverage: the AI review is the only skipper", () => {
  /* The chips still ask for every topic, so a person CAN say it all here -
     the review then decides what that covered, not a regex. */
  const RICH =
    "I moved here for work. Weekdays are office and the gym early. Weekends I like a quiet café " +
    "where I can read. With a free evening I'd usually read or walk. I'm not vegetarian. " +
    "Filter coffee, no sugar. I'm quite introverted. I'm hoping to find a couple of regular places.";

  test("a rich answer keeps every topic question in the flow", () => {
    const before = keys(newcomer);
    const after = keys({ ...newcomer, about_you: RICH });
    assert.deepEqual(after, before, "no keyword rule removes a question any more");
  });

  test("a sparse answer changes nothing either", () => {
    assert.deepEqual(
      keys({ ...newcomer, about_you: "I am 27 and I work in software." }),
      keys(newcomer),
    );
  });

  test("the AI review's skip list is the only thing that removes a question", () => {
    const flow = screenFlow(newcomer, { weekends: true, food_drink: true });
    const ks = flow.map((q) => q.key);
    assert.ok(!ks.includes("weekends"), "named by the review: skipped");
    assert.ok(!ks.includes("food_drink"), "named by the review: skipped");
    assert.ok(ks.includes("hopes"), "an unnamed question keeps its place");
  });

  test("the prompt still tells the person what to cover, one line at a time", () => {
    const help = questionByKey("about_you")!.help!;
    /* CHANGED 2026-12-14, PM: "there is no chip anymore". The chips were
       replaced by the guided sequence on 2026-12-13 and this line still
       told the person to tap one. The promise it defends - that anything
       covered here is not asked again - is unchanged. */
    /* CHANGED 2026-12-18: the help text was rewritten crisp - type or mic,
       the 10-second wait. 17 -> 16 on 2026-12-20, when the native-place
       starter left this round for a wired question of its own. */
    assert.match(help, /16 short sentences, one at a time/i, "it says how many lines there are");
    assert.match(help, /tap the mic and speak it/i, "either input mode is named");
    assert.match(help, /wait about 10 seconds/i, "the wait for the next sentence is named");
    assert.ok(!/chip/i.test(help), "and never points at a control that is gone");
    assert.match(help, /won't ask again/i, "and it promises not to ask twice (the AI review keeps that promise)");
    assert.match(help, /more correct and detailed/i, "it asks for correct, detailed answers");
    for (const k of [
      "weekdays", "weekends", "free_time", "hopes", "food_veg", "food_drink", "meeting_people",
      "languages", "marital_status", "occupation", "passion", "moved_reason",
      /* gender left this list on 2026-12-13 (PM: "Remove gender question
         from 'tell me about yourself'"). It is still asked, on its own
         screen, where the privacy notice can sit beside it.
         native_place left it the same way on 2026-12-20, and is asked
         just after "Where did you move from?" - the two place questions
         together, each with its own two dropdowns. */
      "absolute_nos", "open_to_meet",
    ]) {
      assert.ok(
        ABOUT_YOU_CHIPS.some((c) => c.key === k || c.also?.includes(k)),
        `topic "${k}" needs a chip, or nobody asks for it`,
      );
    }
  });

  test("gender is NOT one of the starters any more (PM 2026-12-13)", () => {
    /* "Remove gender question from 'tell me about yourself'". The
       question itself stays on its own screen, where the notice saying
       what it is for and who sees it can sit beside it - context an
       open-ended line in a paragraph about weekends could never give. */
    assert.equal(ABOUT_YOU_CHIPS.find((c) => c.key === "gender"), undefined);
    assert.ok(questionByKey("gender"), "the question itself is untouched");
  });

  test("no two chips look like the same question (PM request 2026-12-03: REMOVE DUPLICATION)", () => {
    const labels = ABOUT_YOU_CHIPS.map((c) => c.label);
    assert.equal(new Set(labels).size, labels.length, "every chip label is unique");
    assert.ok(!labels.includes("Where I'm staying"), "merged into My place");
    assert.ok(!labels.includes("My work"), "merged into What I do");
    assert.ok(!labels.includes("My office or college"), "reworded for anyone, not only the working");
  });

  test("the occupation categories include not-working lives", () => {
    /* PM rule 2026-12-04 retired the day-place question; the occupation
       question itself still covers the not-working lives. */
    const occupation = questionByKey("occupation")!;
    assert.ok((occupation.options ?? []).includes("Currently not working"));
    assert.ok((occupation.options ?? []).includes("Retired"));
  });
});

/* -------------------------------------------------------------- reporting - */

/* ------------------------------------------------------------- integrity -- */

describe("catalogue integrity", () => {
  test("no duplicate keys", () => {
    const k = QUESTIONS.map((q) => q.key);
    assert.equal(new Set(k).size, k.length);
  });

  test("every question has a prompt and a type", () => {
    for (const q of QUESTIONS) {
      assert.ok(q.prompt.trim().length > 0, q.key);
      assert.ok(q.type, q.key);
    }
  });

  test("every choice question has options, from one source or the other", () => {
    for (const q of QUESTIONS.filter((x) => x.type === "choice")) {
      assert.ok(q.options || q.optionsFor, `${q.key} needs options`);
    }
  });

  test("the private questions stay private in their own words", () => {
    for (const k of ["gender", "age_band"]) {
      const q = questionByKey(k)!;
      assert.equal(q.group, "private");
    }
    /* CHANGED 2026-12-14: the PM removed gender's help line ("Ally keeps
       this for matching only..."), so there is no sentence left to assert
       on. What still has to hold is the thing the line only described:
       both questions are in the PRIVATE group and carry privateNote, and
       the age band keeps its own promise. */
    assert.equal(questionByKey("gender")!.help, undefined, "the line is gone, as asked");
    assert.equal(questionByKey("gender")!.privateNote, true, "the treatment is not");
    assert.equal(questionByKey("age_band")!.privateNote, true);
    assert.match(questionByKey("age_band")!.help!, /never shown/i);
  });

  test("no question asks for health, religion or caste", () => {
    const text = QUESTIONS.map((q) => `${q.prompt} ${q.help ?? ""}`).join(" ").toLowerCase();
    for (const banned of ["religion", "caste", "health condition", "disability", "medical"]) {
      assert.ok(!text.includes(banned), `onboarding must not ask about ${banned}`);
    }
  });
});

/* ------------------------------------------------- name and place rules --- */

describe("the name is letters only", () => {
  const v = questionByKey("name")!.validate!;

  test("a plain name passes, one word or two", () => {
    assert.equal(v("Aarav"), null);
    assert.equal(v("Meera Iyer"), null);
  });

  test("digits, symbols and a lone space fail, with a message a person can act on", () => {
    for (const bad of ["Aarav1", "Aarav_Sharma", "A@rav", "  "]) {
      assert.ok(v(bad), `"${bad}" must not pass`);
    }
    assert.match(v("Aarav1"), /letters only/i);
  });
});

describe("where you moved from is a validated city and state", () => {
  const q = questionByKey("moved_from")!;
  const v = q.validate!;

  test("the options are real places, spelled one way", () => {
    assert.ok(MOVE_FROM_OPTIONS.includes("Pune, Maharashtra"));
    assert.ok(MOVE_FROM_OPTIONS.includes("Chennai, Tamil Nadu"));
    assert.ok(MOVE_FROM_OPTIONS.every((o) => /^[A-Za-z ]+, [A-Za-z ]+$/.test(o)));
  });

  test("a listed pick passes, and so does a TYPED city with a real state (PM request 2026-12-03)", () => {
    assert.equal(v("Pune, Maharashtra"), null);
    /* The PM typed "chapra, Bihar" and was refused - only big cities were
       listed. Now the state is what is validated (picked, never typed into
       being) and the city half accepts the person's own words. */
    assert.equal(v("Chhapra, Bihar"), null, "Chhapra is not on the list, but Bihar is real");
    assert.equal(v("Some Small Town, Bihar"), null, "a typed town with a picked state passes");
    /* PM 2026-12-23: the typed-shape error message is no longer displayed -
       invalid input returns an empty message, valid returns null; validity
       itself is enforced server-side (actions.ts isRealPlace). */
    assert.equal(v("Narnia"), "", "no state at all must not pass (no message shown)");
    assert.equal(v("Pune"), "", "a city without the state is not a pick yet (no message shown)");
    assert.equal(v("Pune, Narnia"), "", "a made-up state must not pass (no message shown)");
  });

  /* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at
     5.49.19 PM"): "Remove duplicate state entries" - and PM rule
     2026-12-04: "PLS ASK destination state and city" (the city is asked
     on its OWN screen now, so nothing shares this card). The move-from
     question is ONE typed "City, State" box: its help teaches the typed
     shape and its error says the shape too, never a state dropdown of
     its own. native_place keeps the cascade and its old help/error. */
  test("the move-from question asks for the typed shape, not a second state dropdown", () => {
    assert.ok(!/pick your state/i.test(q.help!), "no second state instruction on a paired screen");
    assert.match(q.help!, /for example: patna, bihar/i);
    assert.equal(v("Pune"), "", "the typed-shape error message is no longer displayed (PM 2026-12-23); validity is enforced server-side");
    assert.equal(v("Patna, Bihar"), null);

    const native = questionByKey("native_place")!;
    assert.match(native.help!, /pick the state/i, "the unpaired place keeps its cascade help");
    assert.equal(native.validate!("Chhapra, Bihar"), null);
    assert.equal(native.validate!("Pune"), "", "invalid place shows no message (PM 2026-12-23)");
  });

  test("the typed-city rule is a shared contract, and the state half is strict", () => {
    assert.ok(isRealPlace("Chhapra, Bihar"));
    assert.ok(isRealPlace("Some Small Town, Bihar"));
    assert.ok(!isRealPlace("Pune"));
    assert.ok(!isRealPlace("Pune, Narnia"));
    assert.ok(!isRealPlace("Narnia"));
  });

  test("every state and union territory is covered, each with cities to show", () => {
    for (const st of MOVE_FROM_STATES) {
      assert.ok(citiesInState(st).length >= 1, `${st} needs at least one city`);
    }
    /* The states the PM's move-from story can reach: Bihar (Chhapra's),
       plus the small ones a flat big-city list skips. */
    for (const st of ["Bihar", "Tripura", "Manipur", "Nagaland", "Mizoram", "Arunachal Pradesh", "Sikkim", "Ladakh", "Andaman and Nicobar Islands"]) {
      assert.ok(MOVE_FROM_STATES.includes(st), `${st} is in the state dropdown`);
    }
    assert.ok(citiesInState("Bihar").includes("Chhapra"));
  });

  test("a settled person is asked it too (PM rule 2026-12-04: no branch rules)", () => {
    assert.ok(keys(settled).includes("moved_from"), "only the AI review may skip it; no rule does");
  });
});

/* --------------------------------------------- what Ally suggests today --- */

describe("what are you looking for is mandatory, and Ally suggests from what it knows", () => {
  test("it is mandatory, after the place cards (PM sequence 2026-12-04)", () => {
    const q = questionByKey("looking_for")!;
    assert.equal(q.mandatory, true);
    /* PM sequence: about_you, has_place, home_area, then looking_for. */
    const order = keys(newcomer);
    assert.ok(order.indexOf("looking_for") > order.indexOf("about_you"));
    assert.ok(order.indexOf("looking_for") > order.indexOf("has_place"));
    assert.ok(order.indexOf("looking_for") > order.indexOf("home_area"));
  });

  /* Themes, not a list of places (2026-12-03): the chips used to
      enumerate a tiny slice of the world and could never be complete.

      REWRITTEN 2026-12-21 to what Ally can actually do. PM, verbatim:
      "Ally does not help in getting job or singing a song etc. Ally can
      only help with tasks / actions needed to settle in the city" - and
      then the list: information about the city, public housing links, a
      platform to connect with locals, information about places nearby
      (essentials, non-essentials, events), and help setting up a
      routine. A live profile had answered "Help me get a job" and "help
      me sing a song", and the old first chip promised to set up
      somebody's wifi, which Ally does not do either. */
  test("the options are what Ally can actually do, one chip each", () => {
    assert.deepEqual(LOOKING_FOR_THEMES, [
      "Answer my questions about this city",
      "Point me to places to live",
      "Show me the essentials nearby",
      "Show me places to explore",
      "Tell me what's happening nearby",
      "Connect me with locals who can help",
      "Help me build a routine here",
    ]);
    for (const o of LOOKING_FOR_THEMES) assert.ok(o.length <= 45, `"${o}" must be short enough for one row`);
  });

  test("every one of the PM's five capabilities has a chip", () => {
    const has = (re: RegExp) => LOOKING_FOR_THEMES.some((o) => re.test(o));
    assert.ok(has(/questions about this city/i), "information about the city");
    assert.ok(has(/places to live/i), "public housing links");
    assert.ok(has(/locals/i), "the platform for connecting with locals");
    assert.ok(has(/essentials nearby/i), "essentials");
    assert.ok(has(/places to explore/i), "non-essentials");
    assert.ok(has(/happening nearby/i), "events");
    assert.ok(has(/routine/i), "setting up a routine");
  });

  test("and NOTHING promises what Ally cannot do", () => {
    /* The verbs are the test: Ally points at, shows, tells and connects.
       It does not get, fix, arrange, set up or secure. */
    for (const o of LOOKING_FOR_THEMES) {
      assert.ok(!/\b(get me|find me a job|wifi|set up -)\b/i.test(o), `"${o}" promises a service`);
      assert.ok(!/\bjob\b/i.test(o), `"${o}" - Ally does not find anybody a job`);
    }
  });

  test("the same themes for everyone - no derived place list", () => {
    const a = questionByKey("looking_for")!.optionsFor!({ about_you: "I love a quiet café and I cycle" });
    const b = questionByKey("looking_for")!.optionsFor!({ about_you: "" });
    assert.deepEqual(a, b);
    assert.equal(a.length, LOOKING_FOR_THEMES.length, "the themes, and nothing derived");
  });

  test("looking for is a multi-select of short options, not long sentences", () => {
    const q = questionByKey("looking_for")!;
    assert.equal(q.type, "multi");
    assert.equal(q.prompt, "What are you looking for from Ally?");
    for (const o of q.optionsFor!({ about_you: "" })) {
      assert.ok(o.length <= 45, `"${o}" must be short enough to share a row`);
    }
  });
});

/* --------------------------------------- the whole-person topics (2026-12-03) --- */

describe("the whole-person topics: coverable in the rich answer, never asked twice", () => {
  /* gender left this list on 2026-12-13 (PM: "Remove gender question
     from 'tell me about yourself'"): it is no longer a topic the rich
     answer is expected to cover, and it is still asked on its own
     screen, where the privacy notice sits beside it. */
  /* native_place left this list on 2026-12-20 (PM: "move What is your
     native place? ahead of Tell Me About Yourself and remove its starter
     from that round"): the round no longer asks it, so the rich answer is
     not expected to cover it, and it is asked on its own screen just
     after "Where did you move from?". */
  const TOPICS = [
    "languages", "marital_status", "occupation", "profession", "passion", "moved_reason",
    "absolute_nos", "open_to_meet",
  ];

  /* One thing a person could say, per topic, the way they'd say it in the
     rich answer after tapping the chip. */
  const SAYS: Record<string, string> = {
    languages: "I speak Hindi, English and a bit of Tamil.",
    marital_status: "I'm married.",
    occupation: "I'm a working professional.",
    profession: "I work as a product manager.",
    passion: "I'm passionate about reading and long treks.",
    moved_reason: "I moved here for work.",
    absolute_nos: "I hate crowded malls, never suggest them.",
    gender: "I'm a woman.",
    open_to_meet: "I'm open to meeting new people.",
    native_place: "I'm originally from Lucknow.",
  };

  test("every topic has a chip that asks for it", () => {
    for (const k of TOPICS) {
      /* "profession" is asked for by the merged "What I do" chip
         (its `also` list), not by a chip of its own. */
      assert.ok(
        ABOUT_YOU_CHIPS.some((c) => c.key === k || c.also?.includes(k)),
        `topic "${k}" needs a chip`,
      );
    }
  });

  test("each keeps its place in the flow until the AI review names it (PM rule 2026-12-04)", () => {
    for (const k of TOPICS) {
      /* Profession is no longer a question in the flow at all: it is the
         occupation screen's own detail (PM report 2026-12-04), filled when
         a working pick is in the selection and pinned by the AI review like
         any other field. */
      if (k === "profession") {
        assert.ok(!keys({ ...newcomer, occupation: "Working professional" }).includes(k),
          "the exact-work prompt is the occupation screen's own detail, never a screen of its own");
        continue;
      }
      const base: Answers = newcomer;
      const before = keys(base);
      assert.ok(before.includes(k), `${k} is asked without the rich answer`);
      /* No keyword rule reads the rich answer any more: saying the topic
         here does not remove the question. The AI review's skip list is
         the only thing that does. */
      const after = keys({ ...base, about_you: SAYS[k] });
      assert.ok(after.includes(k), `${k} keeps its place - no deterministic read removes it`);
      const skipped = screenFlow(base, { [k]: true }).map((q) => q.key);
      assert.ok(!skipped.includes(k), `${k} leaves the flow only when the review names it`);
    }
  });

  test("native place: a Profile field, picked from two dropdowns, and optional", () => {
    const q = questionByKey("native_place")!;
    /* A place question, not free text: a state dropdown, then a city
       dropdown, and the stored value is one shape, "City, State". */
    assert.equal(q.type, "place");
    assert.equal(q.prompt, "What is your native place?");
    assert.ok(q.validate);
    assert.equal(q.validate!("Lucknow, Uttar Pradesh"), null, "a real City, State passes");
    assert.equal(q.validate!("Lucknow"), "", "a city without a state does not pass - no message shown (PM 2026-12-23)");
    assert.equal(q.validate!("Narnia, Narnia"), "", "a made-up place does not pass - no message shown (PM 2026-12-23)");
    assert.ok(MOVE_FROM_STATES.includes("Uttar Pradesh"), "the state dropdown's data");
    /* CHANGED 2026-12-13. This froze the hand-written 39-city list for
       Uttar Pradesh, which WAS the defect the PM reported: the dropdown
       read that array and offered Manipur exactly one city under the
       words "Every city and town in Manipur is listed". The bundled LGD
       baseline is merged in now, so the list is the state's municipalities
       rather than a shortlist. Pinning the new list by value would freeze
       the next shortlist just as firmly, so this asserts the PROPERTIES
       that have to hold. */
    const up = citiesInState("Uttar Pradesh");
    for (const city of ["Lucknow", "Kanpur", "Varanasi", "Agra", "Noida", "Vrindavan"])
      assert.ok(up.includes(city), `the registry's own ${city} must survive the merge`);
    assert.ok(up.length > 200, `the whole state, not a shortlist - got ${up.length}`);
    assert.deepEqual(up, [...up].sort((a, b) => a.localeCompare(b)), "A to Z, as the hint says");
    assert.equal(new Set(up.map((c) => c.toLowerCase())).size, up.length, "no duplicates");
    /* No state may be left with a near-empty dropdown again. */
    for (const st of ["Manipur", "Mizoram", "Nagaland", "Bihar"])
      assert.ok(citiesInState(st).length >= 20,
        `${st} has ${citiesInState(st).length} cities - the thin-list defect is back`);
    assert.notEqual(q.mandatory, true, "the R-03 mandatory set is still six");
    assert.ok(!MANDATORY_KEYS.includes("native_place"));
    assert.ok(keys(settled).includes("native_place"), "a settled person has one too");
    /* PM rule 2026-12-04: "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER": the moved_from guard that hid this from a newcomer is gone -
       the answer no longer decides which question shows. The AI review
       may name it as already answered; no rule does. */
    assert.ok(keys({ ...newcomer, moved_from: "Lucknow, Uttar Pradesh" }).includes("native_place"),
      "the flow keeps its place; only the AI review may skip it");
  });

  test("the questions themselves keep their own wording, for someone who does not write it", () => {
    /* "Single or married?" until 2026-12-21, when the chips grew to five
       and a two-way question stopped matching them (PM: "We can add more
       options such as committed and engaged too"). */
    assert.equal(questionByKey("marital_status")!.prompt, "What's your relationship status?");
    assert.equal(questionByKey("languages")!.prompt, "Which languages do you speak? Pick all that fit.");
    assert.ok(questionByKey("occupation")!.options!.includes("Currently not working"));
    assert.ok(questionByKey("occupation")!.options!.includes("Homemaker"));
    /* The meeting choice is gender only: women, men, open to both. A job
       or student status is never part of it - matching reads those from
       the profile, so the question must not re-ask. */
    assert.equal(
      questionByKey("open_to_meet")!.prompt,
      "Are you open to finding company for everyday things - shopping, a coffee, an event?"
    );
    assert.ok(/not a dating app/i.test(questionByKey("open_to_meet")!.help!), "the screen says it is not a dating app");
    const meet = questionByKey("open_to_meet")!.options!;
    assert.ok(meet.includes("Yes, preferably women"));
    assert.ok(meet.includes("Yes, preferably men"));
    assert.ok(meet.includes("Yes, open to both"));
    assert.ok(meet.includes("Not right now"));
    assert.ok(!meet.some((o) => /working|student|profession/i.test(o)), "no occupation in the meeting choice");
  });
});

/* ------------------------------------ type your own, where the list can't have it all --- */

describe("multi questions: the chips are starting points, or a contract", () => {
  test("eating preferences and languages take the person's own words", () => {
    assert.equal(questionByKey("food_veg")!.allowCustom, true, "cuisines and stances vary by household");
    assert.equal(questionByKey("languages")!.allowCustom, true, "India speaks far more than twelve languages");
    assert.equal(questionByKey("looking_for")!.allowCustom, true, "as it always was");
  });

  test("questions whose options the app depends on take none", () => {
    /* Areas feed the distance rules, the occupation and personality labels
       feed Profile and Settings: a value outside the list is a value the
       app cannot honour, so the list stays closed. */
    for (const key of ["home_area", "occupation", "meeting_people"]) {
      assert.notEqual(questionByKey(key)!.allowCustom, true, `${key} is a contract, not a starting point`);
    }
  });

  test("an answered field hides its own question (PM 2026-12-18) - a stored answer is never asked again", () => {
    /* PM 2026-12-18, verbatim shape: "Why is native place asked when it was already said in tell me about yourself". The review pins fields and names skips as two outputs of one call and they can drift; a stored non-list, non-mandatory answer now removes its own question deterministically - a property of the stored answer, not a read of free text. Mandatory questions (the destination city) stay: the screen hydrates from the stored pick. */
    const before = screenFlow({ about_you: "A free evening for me is reading." } as Answers);
    assert.ok(before.some((q) => q.key === "occupation"));
    const after = screenFlow({ occupation: "Working professional", profession: "I work as a content writer" } as Answers);
    assert.ok(!after.some((q) => q.key === "occupation"), "a stored answer hides its own question");
    const withCity = screenFlow({ city: "Pune" } as Answers);
    assert.ok(withCity.some((q) => q.key === "city"), "the mandatory destination city screen always shows, hydrated");
  });

  test("a typed entry joins the selection verbatim - MULTI_SEP keeps it whole", () => {
    const picked = joinedMulti(["Veg only", "Odia food, no onion garlic"]);
    const back = picked.split(MULTI_SEP);
    assert.equal(back[0], "Veg only");
    assert.equal(back[1], "Odia food, no onion garlic");
  });
});

test("a user keystroke cancels the pending auto-caret so the caret advances with every character (PM 2026-12-17)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  const at = page.indexOf("starterKept(next)");
  const onChange = page.slice(at - 700, at + 100);
  assert.match(onChange, /caretToEnd\.current = false;/, "onChange cancels the pending auto-caret first");
});

test("personality types are exhaustive, mutually exclusive, and duplicate-free (PM 2026-12-17)", () => {
  const types = [...PERSONALITY_TYPES];
  /* no duplicates, even after normalising case/whitespace/punctuation */
  const norm = types.map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
  assert.equal(new Set(norm).size, types.length, "no duplicate personality types");
  /* the old triplicate reserved-person chips are gone */
  assert.ok(!types.some((t) => /introvert with exceptions/i.test(t)));
  assert.ok(!types.some((t) => /quiet and thoughtful/i.test(t)));
  /* the social scale is exhaustive: reserved -> slow -> balanced -> outgoing */
  for (const k of ["Quiet and reserved", "Slow to warm up", "Easygoing and balanced", "Social and outgoing"]) {
    assert.ok(types.some((t) => t.startsWith(k)), `scale covers ${k}`);
  }
  /* pace dimension is exclusive */
  assert.ok(types.some((t) => t.startsWith("The planner")) && types.some((t) => t.startsWith("The spontaneous")));
});

test("the professional office question names the settle-in city (PM 2026-12-18)", () => {
  const q = questionByKey("anchor_address")!;
  const out = q.promptFor!({ occupation: "Working professional", city: "Bengaluru" } as Answers);
  assert.equal(out, "Since you are a professional, what is your office name and address in Bengaluru?");
});

describe("PM 2026-12-24: move-from city must differ from the settle-in city", () => {
  test("samePlaceCity compares the city half, case-insensitively, never on empty", () => {
    assert.equal(samePlaceCity("Lucknow, Uttar Pradesh", "Lucknow"), true);
    assert.equal(samePlaceCity("lucknow, Uttar Pradesh", "LUCKNOW"), true);
    assert.equal(samePlaceCity("Patna, Bihar", "Lucknow"), false);
    assert.equal(samePlaceCity("", "Lucknow"), false);
    assert.equal(samePlaceCity(undefined, "Lucknow"), false);
    assert.equal(cityOfPlace("Lucknow, Uttar Pradesh"), "Lucknow");
  });

  test("the move-from dropdown never offers the settle-in city", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    assert.match(PAGE, /citiesInState\(placeStateOf\(current\)!\)\s*\n?\s*\.filter\(\(c\) => !\(q\.key === "moved_from" && answers\.city && c\.toLowerCase\(\) === cityOfPlace\(answers\.city\)\.toLowerCase\(\)\)\)/,
      "the settle-in city is filtered out of the move-from city list");
  });

  test("a clash blocks Next and says why", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    assert.match(PAGE, /q\.key === "moved_from" && answers\.city && samePlaceCity\(current, answers\.city\)/);
    assert.match(PAGE, /!ruleError && !cityClash &&/);
    assert.match(PAGE, /\{cityClash && \(/);
    assert.match(PAGE, /is where you're settling in, so you can't have moved from there/i);
  });

  test("the complete route refuses to persist a clashing pair", () => {
    const ROUTE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "onboarding", "complete", "route.ts"), "utf8");
    assert.match(ROUTE, /if \(samePlaceCity\(answers\.moved_from, answers\.city\)\)/);
    assert.match(ROUTE, /error: "moved_from_same_as_city"/);
  });
});

describe("PM 2026-12-24: the 'Ally noted a few things' notice is removed", () => {
  test("the onboarding page no longer renders or tracks the noted-lines notice", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    const bare = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/noted a few things/.test(bare), "the section text is gone (comments excepted)");
    assert.ok(!/justNoted/.test(bare), "its state is gone too");
    assert.ok(!/notedLines/.test(bare), "the import is gone with it");
  });
});

describe("PM 2026-12-24: native-place help text", () => {
  test("the help line reads the new sentence, not 'Home, before here'", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboarding.ts"), "utf8");
    assert.ok(src.includes("The city and state you're originally from - pick the state first, then the city."));
    assert.ok(!src.includes("Home, before here"));
  });
});
