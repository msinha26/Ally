/* Onboarding flow: ordering, mandatory questions, branching, and the coverage
 * rule that stops Ally asking twice.
 *
 * Run: node --test tests/unit/onboarding.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  ABOUT_YOU_CHIPS, IS_NEW_NO, IS_NEW_YES, isRealPlace, MANDATORY_KEYS, MOVE_FROM_OPTIONS, MOVE_FROM_STATES, NOT_ARRIVED_YET,
  MULTI_SEP, QUESTIONS, applicableFor, citiesInState, joinedMulti, questionByKey, screenFlow,
  LOOKING_FOR_THEMES,
  type Answers,
} from "../../src/frontend/lib/onboarding.ts";
import { CITY_OPTIONS, STATES_COVERED, registryCitiesInState, stateOfCity } from "../../src/frontend/lib/cities.ts";
import {
  COVERAGE_LABEL, COVERS, coveredBy, coveredTopics, listSentence,
} from "../../src/frontend/lib/coverage.ts";
import { anchorIn } from "../../src/frontend/lib/clarify.ts";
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

  test("the destination city is SECOND, right after the name (any city, 2026-12-03)", () => {
    assert.equal(QUESTIONS[1].key, "city");
    assert.deepEqual(questionByKey("city")!.options, CITY_OPTIONS);
  });

  test("are you new to the city is THIRD, right after the city", () => {
    assert.equal(QUESTIONS[2].key, "is_new");
  });

  test("the new-or-settled branch is asked before anything depends on it", () => {
    const order = QUESTIONS.map((q) => q.key);
    const isNewAt = order.indexOf("is_new");
    for (const dependent of ["moved_from", "arrived_on", "has_place", "moved_reason", "stay_length", "moved_with"]) {
      assert.ok(order.indexOf(dependent) > isNewAt, `${dependent} must come after is_new`);
    }
  });

  test("tell us about yourself comes immediately after the basics block", () => {
    const order = keys(newcomer);
    const i = order.indexOf("about_you");
    assert.equal(order[i - 1], "arrived_on", "it follows the arrival question");
    assert.equal(i, 5, "name, city, is_new, moved_from, arrived_on, then about_you");
  });

  test("it is asked exactly once", () => {
    assert.equal(QUESTIONS.filter((q) => q.key === "about_you").length, 1);
  });

  test("every question whose answer is read later comes after it is set", () => {
    const order = QUESTIONS.map((q) => q.key);
    assert.ok(order.indexOf("about_you") < order.indexOf("weekends"));
    assert.ok(order.indexOf("occupation") < order.indexOf("profession"), "what they do is asked before exactly what");
  });
});

/* ------------------------------------------------- the screens walked (2026-12-03) --- */

describe("the destination city is asked on the move-from screen (PM request 2026-12-03)", () => {
  const screens = (a: Answers, skip: Record<string, boolean> = {}) =>
    screenFlow(a, skip).map((q) => q.key);

  test("the move-from question carries the city question on its screen", () => {
    assert.equal(questionByKey("moved_from")!.asksAlongside, "city");
  });

  test("a NEWCOMER never sees the city on a screen of its own", () => {
    const order = screens(newcomer);
    assert.ok(!order.includes("city"), "the city rides the move-from screen");
    assert.equal(order.indexOf("moved_from"), 2, "name, is_new, then the move screen");
    assert.equal(
      order.indexOf("moved_from") + 1, order.indexOf("arrived_on"),
      "the move screen sits where the move-from question always did",
    );
  });

  test("a SETTLED local still answers the city, on its own screen", () => {
    const order = screens(settled);
    assert.ok(order.includes("city"), "no move-from screen, so the city needs its own");
    assert.equal(order.indexOf("city"), 1, "still second, right after the name");
  });

  test("a move the reading covered puts the city back on its own screen", () => {
    const order = screens(newcomer, { moved_from: true });
    assert.ok(!order.includes("moved_from"), "covered, so no move screen");
    assert.ok(order.includes("city"), "the city is never lost with it");
  });

  test("the city answer the reading already pinned is not asked again", () => {
    const order = screens({ ...newcomer, city: "Pune" });
    assert.ok(!order.includes("city"), "the screen shows it as answered, never asks it again");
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

  test("the stored answer is still the city name — the state is the road, not a second answer", () => {
    /* What the question may store is exactly the validated city list. */
    assert.deepEqual(questionByKey("city")!.options, CITY_OPTIONS);
  });

  test("the paired city is mandatory on the screen it shares", () => {
    assert.equal(questionByKey("city")!.mandatory, true);
    assert.equal(questionByKey("moved_from")!.mandatory, true);
  });
});

/* ------------------------------------------------------------ mandatory --- */

describe("the mandatory questions", () => {
  test("exactly seven, and they are the right seven", () => {
    assert.deepEqual(
      MANDATORY_KEYS,
      ["name", "city", "is_new", "moved_from", "arrived_on", "about_you", "looking_for"],
    );
  });

  test("they all come first, before anything optional", () => {
    const order = keys(newcomer);
    for (const k of MANDATORY_KEYS) {
      assert.ok(order.indexOf(k) < 7, `${k} is in the first seven`);
    }
  });

  test("tell us about yourself is mandatory, and is the sixth", () => {
    assert.equal(questionByKey("about_you")!.mandatory, true);
    assert.equal(keys(newcomer).indexOf("about_you"), 5);
  });

  test("it is mandatory for someone settled too, one step earlier", () => {
    // name, city, is_new, arrived_on, about_you: no 'where did you move from'.
    assert.ok(keys(settled).includes("about_you"));
    assert.equal(keys(settled).indexOf("about_you"), 4);
  });

  test("everything else is skippable", () => {
    const optional = QUESTIONS.filter((q) => !q.mandatory);
    assert.ok(optional.length > 14);
    for (const q of optional) assert.notEqual(q.mandatory, true);
  });

  test("where did you move from is mandatory, and only for someone new", () => {
    const q = questionByKey("moved_from")!;
    assert.equal(q.mandatory, true);
    assert.ok(keys(newcomer).includes("moved_from"));
    assert.ok(!keys(settled).includes("moved_from"), "a settled person is not asked where they moved from");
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
       NEW only — it is the one answer that must never become a date. */
    assert.ok(forNew.includes(NOT_ARRIVED_YET), "a newcomer can still be on the train");
    assert.ok(!forSettled.includes(NOT_ARRIVED_YET), "'not arrived yet' after five years is not an answer");
    assert.ok(forSettled.some((o) => /years/.test(o)));
  });
});

/* ------------------------------------------------------------ branching --- */

describe("new or settled changes the flow", () => {
  test("a settled person is not asked the newcomer questions", () => {
    const k = keys(settled);
    for (const skip of ["moved_from", "has_place", "moved_reason", "stay_length", "moved_with"]) {
      assert.ok(!k.includes(skip), `${skip} should not be asked`);
    }
  });

  test("a settled person IS still asked who they are and how to reach them", () => {
    const k = keys(settled);
    for (const ask of ["name", "is_new", "arrived_on", "about_you", "home_area", "gender", "helper_role"]) {
      assert.ok(k.includes(ask), `${ask} should be asked`);
    }
  });

  test("there is no housing budget question: Ally does not ask rent numbers", () => {
    assert.ok(!QUESTIONS.some((x) => x.key === "housing_budget"));
  });

  test("what they do is asked only once they say they work", () => {
    assert.ok(keys({ ...newcomer, occupation: "Working professional | Freelancer" }).includes("profession"));
    assert.ok(!keys({ ...newcomer, occupation: "Student" }).includes("profession"));
  });

  test("a settled person has a noticeably shorter flow", () => {
    assert.ok(keys(settled).length < keys(newcomer).length - 4);
  });
});

/* -------------------------------------------------------- why did you move */

describe("which of these best describes you", () => {
  const q = questionByKey("moved_reason")!;

  test("'Something else' demands a written reason", () => {
    assert.equal(q.needsDetailWhen, "Something else");
    assert.ok(q.detailPrompt && q.detailPrompt.length > 0);
  });

  test("it offers work, studies, staycation and homemaker before something else", () => {
    for (const o of [
      "I moved for a job", "I moved for my studies",
      "I'm here on a staycation or travelling", "I'm a homemaker, not working right now",
    ]) {
      assert.ok(q.options!.includes(o));
      assert.notEqual(q.needsDetailWhen, o);
    }
  });

  test("it is only asked of someone new", () => {
    assert.ok(keys(newcomer).includes("moved_reason"));
    assert.ok(!keys(settled).includes("moved_reason"));
  });

  test("it comes before the office question, the stay length and who came", () => {
    const order = keys(newcomer);
    assert.ok(order.indexOf("moved_reason") < order.indexOf("anchor_address"));
    assert.ok(order.indexOf("moved_reason") < order.indexOf("stay_length"));
    assert.ok(order.indexOf("moved_reason") < order.indexOf("moved_with"));
  });
});

describe("where your day happens", () => {
  const q = questionByKey("anchor_address")!;

  test("a student is asked for their college, a homemaker with family for the family's", () => {
    assert.equal(q.promptFor!({ ...newcomer, moved_reason: "I moved for my studies" }), "Where's your college?");
    assert.equal(
      q.promptFor!({ ...newcomer, moved_reason: "I'm a homemaker, not working right now", moved_with: "With family" }),
      "Where does your family head to work or college?",
    );
    assert.equal(q.promptFor!({ ...newcomer, moved_reason: "I moved for a job" }), "Where's your office?");
  });

  test("someone on a staycation or travelling is never asked", () => {
    assert.ok(!keys({ ...newcomer, moved_reason: "I'm here on a staycation or travelling" }).includes("anchor_address"));
  });

  test("someone whose answer says where their day happens is not asked again", () => {
    const saidIt = { ...newcomer, about_you: "I'm renting a flat in Koramangala and my office is in Whitefield." };
    assert.ok(!keys(saidIt).includes("has_place"));
    assert.ok(!keys(saidIt).includes("home_area"));
    assert.ok(!keys(saidIt).includes("anchor_address"));
  });

  /* The live complaint: the person said where they LIVE, the office
     question never fired, and Home then claimed an office anyway. Where
     they live must never swallow the office question. */
  test("saying only where you live does not skip the office question", () => {
    const onlyLives = { ...newcomer, about_you: "I'm renting a flat in Koramangala." };
    assert.ok(!keys(onlyLives).includes("has_place"));
    assert.ok(!keys(onlyLives).includes("home_area"));
    assert.ok(keys(onlyLives).includes("anchor_address"), "the office question is still asked");
  });
});

/* ------------------------------------------------------- meeting people --- */

describe("personality types, as many as fit", () => {
  const q = questionByKey("meeting_people")!;

  test("it is a multi-select of personality types, not a scale", () => {
    assert.equal(q.type, "multi");
    for (const o of q.options!) {
      assert.ok(!/^\d$/.test(o), `"${o}" must not be a bare number`);
      assert.match(o, /—/, `each type carries an example: "${o}"`);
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

  test("gender is asked as how to address you, age as which group you fall in", () => {
    assert.equal(questionByKey("gender")!.prompt, "Gender");
    assert.equal(questionByKey("age_band")!.prompt, "Which age group do you fall in?");
  });

  test("check-ins are a consent question, not a time", () => {
    const q = questionByKey("checkin_ok")!;
    assert.match(q.prompt, /will you be ok/i);
    assert.equal(q.type, "choice");
    assert.ok(!QUESTIONS.some((x) => x.key === "checkin_time"), "the time question is gone");
  });

  test("helper is asked only of someone settled, never of a newcomer", () => {
    assert.ok(!keys(newcomer).includes("helper_role"), "a newcomer on day two has nothing to be reached about");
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

describe("coverage: a question is never asked twice", () => {
  /* Covers every topic the question-3 chips ask about. The bias is towards
     asking, so a fixture that misses one must still see that question. */
  const RICH =
    "I moved here for work. Weekdays are office and the gym early. Weekends I like a quiet café " +
    "where I can read. With a free evening I'd usually read or walk. I'm not vegetarian. " +
    "Filter coffee, no sugar. I'm quite introverted. I'm hoping to find a couple of regular places.";
  const PROMPT_TOPICS = [
    "weekdays", "weekends", "free_time", "hopes", "food_veg", "food_drink", "meeting_people",
  ];

  test("a rich answer covers every topic the prompt asked for", () => {
    const covered = coveredTopics(RICH);
    for (const k of PROMPT_TOPICS) {
      assert.ok(covered.includes(k), `expected "${k}" to be covered`);
    }
  });

  test("and those questions then disappear from the flow", () => {
    const before = keys(newcomer);
    const after = keys({ ...newcomer, about_you: RICH });
    for (const k of PROMPT_TOPICS) {
      assert.ok(before.includes(k), `${k} is asked without the rich answer`);
      assert.ok(!after.includes(k), `${k} is NOT asked after the rich answer`);
    }
    /* "I moved here for work" covers why they moved, so that question goes
       too (the 2026-12-03 whole-person request: the chips ask for it). */
    assert.ok(!after.includes("moved_reason"), "why they moved was answered in the text");
    assert.equal(before.length - after.length, PROMPT_TOPICS.length + 1);
  });

  test("a sparse answer covers only what it actually says", () => {
    /* "I work in software" states what they do, and since the whole-person
       request the rich answer can carry that: it covers the occupation —
       and nothing else. The bias stays towards asking: their exact work is
       still asked, because "in software" is not "a product manager". */
    const sparse = "I am 27 and I work in software.";
    const covered = coveredTopics(sparse);
    assert.deepEqual(covered, ["occupation"]);
    const after = keys({ ...newcomer, about_you: sparse });
    assert.ok(!after.includes("occupation"), "what they do was answered in the text");
    assert.ok(after.includes("languages"), "but the languages question is still asked");
    assert.ok(after.includes("marital_status"), "and single or married");
    assert.equal(after.length, keys(newcomer).length - 1);
  });

  test("a partial answer skips only what it actually covered", () => {
    const partial = "Weekends I like a quiet café. Filter coffee, no sugar.";
    const covered = coveredTopics(partial);
    assert.ok(covered.includes("weekends"));
    assert.ok(covered.includes("food_drink"));
    assert.ok(!covered.includes("hopes"), "it said nothing about hopes");

    const after = keys({ ...newcomer, about_you: partial });
    assert.ok(!after.includes("weekends"));
    assert.ok(!after.includes("food_drink"));
    assert.ok(after.includes("hopes"), "so Ally still asks about hopes");
  });

  test("no answer covers nothing", () => {
    assert.deepEqual(coveredTopics(""), []);
    assert.deepEqual(coveredTopics("   "), []);
    assert.equal(coveredBy("", "weekends"), false);
  });

  test("an unknown topic is never reported as covered", () => {
    assert.equal(coveredBy(RICH, "not_a_topic"), false);
  });

  test("every topic has a label to report it by", () => {
    for (const k of Object.keys(COVERS)) {
      assert.ok(COVERAGE_LABEL[k], `"${k}" needs a human label`);
    }
  });

  test("the prompt tells the person what to cover", () => {
    /* The wordy subtext is gone; the topics live in the chips now. The rule
       the subtext carried survives: every topic, plus the promise. */
    const help = questionByKey("about_you")!.help!;
    assert.match(help, /chip/i, "it points at the chips, not a paragraph");
    assert.match(help, /won't ask again/i, "and it promises not to ask twice");
    /* PM request 2026-12-04: the screen says why detail is worth the
       person's time — the better the information, the better the
       personalised recommendations. */
    assert.match(help, /more detailed and accurate/i, "it asks for detail");
    assert.match(help, /personalised for your needs/i, "and promises personalisation back");
    for (const k of Object.keys(COVERS)) {
      /* where_you_work is the one exception (PM request 2026-12-03: the
         "My day is usually in" chip was badly and confusingly phrased, so
         the chip is gone). The topic is not lost: the anchor question
         asks it on its own wired screen, "Where's your office?" for a
         working person and "Where does your day usually happen?" for
         anyone else. */
      if (k === "where_you_work") {
        assert.equal(questionByKey("anchor_address")!.type, "area",
          "where_you_work has a wired question of its own, chip or not");
        continue;
      }
      assert.ok(
        ABOUT_YOU_CHIPS.some((c) => c.key === k || c.also?.includes(k)),
        `topic "${k}" needs a chip, or nobody asks for it`,
      );
    }
  });

  test("the gender chip is labelled Gender, plainly (PM request 2026-12-03)", () => {
    const chip = ABOUT_YOU_CHIPS.find((c) => c.key === "gender")!;
    assert.equal(chip.label, "Gender");
  });

  test("the work said in the chip's words is never asked again (PM report 2026-12-03)", () => {
    /* She typed "What I do: I'm a content writer" in the rich answer,
       picked Working professional when the category question came, and
       was STILL asked "And what exactly do you do?" — the read only knew
       "I work as...", not the chip's own shape. */
    const said = "What I do: I'm a content writer";
    assert.ok(coveredBy(said, "profession"), "the chip's sentence covers the work");
    const after = keys({ ...newcomer, occupation: "Working professional", about_you: said });
    assert.ok(!after.includes("profession"), "so the exact-work question is never re-asked");
    /* An unsure answer does NOT cover: the question is asked, honestly. */
    const unsure = "What I do: I don't know yet";
    assert.ok(!coveredBy(unsure, "profession"));
    assert.ok(keys({ ...newcomer, occupation: "Working professional", about_you: unsure }).includes("profession"));
  });

  test("no two chips look like the same question (PM request 2026-12-03: REMOVE DUPLICATION)", () => {
    const labels = ABOUT_YOU_CHIPS.map((c) => c.label);
    assert.equal(new Set(labels).size, labels.length, "every chip label is unique");
    /* The merged pairs: what used to be two chips is now one, and its
       answer covers BOTH topics' questions. */
    assert.ok(!labels.includes("Where I'm staying"), "merged into My place");
    assert.ok(!labels.includes("My work"), "merged into What I do");
    assert.ok(!labels.includes("My office or college"), "reworded for anyone, not only the working");
  });

  test("a merged chip's one sentence answers BOTH questions it covers", () => {
    /* "My place": whether they have a place AND where it is. */
    const place = "About my place: I'm staying in a PG in Koramangala";
    assert.ok(coveredBy(place, "housing"));
    assert.ok(coveredBy(place, "where_you_live"));
    const afterPlace = keys({ ...newcomer, about_you: place });
    assert.ok(!afterPlace.includes("has_place"), "the have-you-found-a-place question was answered");
    assert.ok(!afterPlace.includes("home_area"), "and so was the area question");
    /* "What I do": the category AND the exact work. */
    const work = "What I do: I work as a product manager";
    assert.ok(coveredBy(work, "occupation"));
    assert.ok(coveredBy(work, "profession"));
    const working = { ...newcomer, occupation: "Working professional" };
    const afterWork = keys({ ...working, about_you: work });
    assert.ok(!afterWork.includes("profession"), "the exact-work question was answered");
    /* "What I do" is honest for someone NOT working too (PM request
       2026-12-03: "can't anyone be not working?"). */
    const home = "What I do: I am a homemaker, not working right now";
    assert.ok(coveredBy(home, "occupation"));
    const afterHome = keys({ ...newcomer, about_you: home });
    assert.ok(!afterHome.includes("occupation"), "the occupation question was answered");
    assert.ok(afterHome.includes("profession") === false, "no work question for someone not working");
  });

  test("where the day happens is asked of anyone, working or not", () => {
    const anchor = questionByKey("anchor_address")!;
    /* The chip answer anyone can give, office or not. */
    const day = "My day is usually in Koramangala";
    assert.ok(coveredBy(day, "where_you_work"));
    const after = keys({ ...newcomer, about_you: day });
    assert.ok(!after.includes("anchor_address"), "the anchor question was answered in the text");
    assert.equal(anchorIn(day), "Koramangala", "and the anchor was pinned from it");
    /* The occupation categories include not-working lives. */
    const occupation = questionByKey("occupation")!;
    assert.ok((occupation.options ?? []).includes("Currently not working"));
    assert.ok((occupation.options ?? []).includes("Retired"));
    /* A homemaker is asked where their DAY happens, not where their office is. */
    assert.equal(
      anchor.promptFor!({ moved_reason: "I'm a homemaker, not working right now" }),
      "Where does your day usually happen?",
    );
  });
});

/* -------------------------------------------------------------- reporting - */

describe("reporting what was skipped", () => {
  test("one topic reads as a single phrase", () => {
    assert.equal(listSentence(["your weekends"]), "your weekends");
  });

  test("two are joined with and", () => {
    assert.equal(listSentence(["a", "b"]), "a and b");
  });

  test("three or more use commas then and", () => {
    assert.equal(listSentence(["a", "b", "c"]), "a, b and c");
  });

  test("an empty list is an empty string", () => {
    assert.equal(listSentence([]), "");
  });
});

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
    /* Gender may now reach a summary when the person's own words say it,
       so its help no longer promises "never shown" — but it still promises
       matching-only, and the age band's help still does. */
    assert.match(questionByKey("gender")!.help!, /matching only/i);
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
    /* The PM typed "chapra, Bihar" and was refused — only big cities were
       listed. Now the state is what is validated (picked, never typed into
       being) and the city half accepts the person's own words. */
    assert.equal(v("Chhapra, Bihar"), null, "Chhapra is not on the list, but Bihar is real");
    assert.equal(v("Some Small Town, Bihar"), null, "a typed town with a picked state passes");
    assert.ok(v("Narnia"), "no state at all must not pass");
    assert.ok(v("Pune"), "a city without the state is not a pick yet");
    assert.ok(v("Pune, Narnia"), "a made-up state must not pass");
    assert.match(v("Pune"), /pick/i);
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

  test("a settled person is never asked", () => {
    assert.ok(!keys(settled).includes("moved_from"));
  });
});

/* --------------------------------------------- what Ally suggests today --- */

describe("what are you looking for is mandatory, and Ally suggests from what it knows", () => {
  test("it is mandatory, right after tell us about yourself", () => {
    const q = questionByKey("looking_for")!;
    assert.equal(q.mandatory, true);
    const order = keys(newcomer);
    assert.equal(order.indexOf("looking_for"), order.indexOf("about_you") + 1);
  });

  /* Themes, not a list of places (2026-12-03): the chips used to
      enumerate a tiny slice of the world and could never be complete.
      The four themes are stable and cover the ground. */
  test("the options are the four high-level themes", () => {
    assert.deepEqual(LOOKING_FOR_THEMES, [
      "Help me set up - house, wifi, the basics",
      "Help me know the places nearby",
      "Help me know what's happening around",
      "Help me find company for errands",
    ]);
    for (const o of LOOKING_FOR_THEMES) assert.ok(o.length <= 45, `"${o}" must be short enough for one row`);
  });

  test("the same themes for everyone - no derived place list", () => {
    const a = questionByKey("looking_for")!.optionsFor!({ about_you: "I love a quiet café and I cycle" });
    const b = questionByKey("looking_for")!.optionsFor!({ about_you: "" });
    assert.deepEqual(a, b);
    assert.equal(a.length, 4, "exactly the four themes, no more");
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
  const TOPICS = [
    "languages", "marital_status", "occupation", "profession", "passion", "moved_reason",
    "absolute_nos", "gender", "open_to_meet", "native_place",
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

  test("every topic has a chip that asks for it, and a label to report it by", () => {
    for (const k of TOPICS) {
      /* "profession" is asked for by the merged "What I do" chip
         (its `also` list), not by a chip of its own. */
      assert.ok(
        ABOUT_YOU_CHIPS.some((c) => c.key === k || c.also?.includes(k)),
        `topic "${k}" needs a chip`,
      );
      assert.ok(COVERAGE_LABEL[k], `topic "${k}" needs a human label`);
    }
  });

  test("each is a wired question that DISAPPEARS once the rich answer covered it", () => {
    for (const k of TOPICS) {
      /* Profession is only wired for someone who said they work, so its
         "before" fixture carries an occupation — the coverage then removes
         it, exactly as it does live. */
      const base: Answers =
        k === "profession" ? { ...newcomer, occupation: "Working professional" } : newcomer;
      const before = keys(base);
      assert.ok(before.includes(k), `${k} is asked without the rich answer`);
      const after = keys({ ...base, about_you: SAYS[k] });
      assert.ok(!after.includes(k), `${k} is NOT asked after the rich answer said it`);
      /* And it removed ONLY what the answer said: mostly exactly one
         question. One honest exception: "I'm open to meeting new people"
         says how they meet people as well, so the personality question is
         honestly covered by it too. Profession used to be the second
         exception; since 2026-12-03 an answered field removes its own
         question from the flow, so the profession fixture (whose
         occupation is already answered) starts without the occupation
         question and the rich answer removes just the one. */
      const expectGone = k === "open_to_meet" ? 2 : 1;
      assert.equal(before.length - after.length, expectGone, `${k}: only what it said is skipped`);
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
    assert.ok(q.validate!("Lucknow"), "a city without a state does not pass");
    assert.ok(q.validate!("Narnia, Narnia"), "a made-up place does not pass");
    assert.ok(MOVE_FROM_STATES.includes("Uttar Pradesh"), "the state dropdown's data");
    assert.deepEqual(citiesInState("Uttar Pradesh"), ["Noida", "Greater Noida", "Lucknow", "Kanpur", "Varanasi", "Agra", "Meerut", "Ghaziabad", "Prayagraj", "Bareilly", "Aligarh", "Moradabad", "Saharanpur", "Gorakhpur", "Firozabad", "Jhansi", "Muzaffarnagar", "Mathura", "Rampur", "Shahjahanpur", "Farrukhabad", "Hapur", "Etawah", "Mirzapur", "Bulandshahr", "Sambhal", "Amroha", "Raebareli", "Orai", "Sitapur", "Banda", "Jaunpur", "Azamgarh", "Badaun", "Gonda", "Unnao", "Khurja", "Modinagar", "Vrindavan"]);
    assert.notEqual(q.mandatory, true, "the R-03 mandatory set is still six");
    assert.ok(!MANDATORY_KEYS.includes("native_place"));
    assert.ok(keys(settled).includes("native_place"), "a settled person has one too");
    /* The same question is never asked twice (PM request 2026-12-03): a
       newcomer answered "Where did you move from?" earlier, so the native
       place question does not follow it. */
    assert.ok(!keys({ ...newcomer, moved_from: "Lucknow, Uttar Pradesh" }).includes("native_place"),
      "a newcomer who named where they moved from is not asked it again as native place");
  });

  test("the questions themselves keep their own wording, for someone who does not write it", () => {
    assert.equal(questionByKey("marital_status")!.prompt, "Single or married?");
    assert.equal(questionByKey("languages")!.prompt, "Which languages do you speak? Pick all that fit.");
    assert.ok(questionByKey("occupation")!.options!.includes("Currently not working"));
    assert.ok(questionByKey("occupation")!.options!.includes("Homemaker"));
    /* The meeting choice is gender only: women, men, open to both. A job
       or student status is never part of it — matching reads those from
       the profile, so the question must not re-ask. */
    assert.equal(
      questionByKey("open_to_meet")!.prompt,
      "Are you open to finding company for everyday things — shopping, a coffee, an event?"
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

  test("the occupation question never appears once the field is answered (PM 2026-12-03)", () => {
    /* Her report: "I already specified I am a content writer - why was I
       asked whether I am working professional, student, etc.?" The
       reading derives Working professional from the stated profession;
       the question leaves the flow instead of asking twice. */
    const before = screenFlow({ about_you: "A free evening for me is reading." } as Answers);
    assert.ok(before.some((q) => q.key === "occupation"));
    const after = screenFlow({ occupation: "Working professional", profession: "I work as a content writer" } as Answers);
    assert.ok(!after.some((q) => q.key === "occupation"), "answered: never asked again");
  });

  test("a typed entry joins the selection verbatim — MULTI_SEP keeps it whole", () => {
    const picked = joinedMulti(["Veg only", "Odia food, no onion garlic"]);
    const back = picked.split(MULTI_SEP);
    assert.equal(back[0], "Veg only");
    assert.equal(back[1], "Odia food, no onion garlic");
  });
});
