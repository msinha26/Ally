/* Onboarding flow: ordering, mandatory questions, branching, and the coverage
 * rule that stops Ally asking twice.
 *
 * Run: node --test tests/unit/onboarding.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  ABOUT_YOU_CHIPS, IS_NEW_NO, IS_NEW_YES, MANDATORY_KEYS, MOVE_FROM_OPTIONS, QUESTIONS,
  applicableFor, questionByKey, suggestFor, type Answers,
} from "../../src/frontend/lib/onboarding.ts";
import {
  COVERAGE_LABEL, COVERS, coveredBy, coveredTopics, listSentence,
} from "../../src/frontend/lib/coverage.ts";

const keys = (a: Answers) => applicableFor(a).map((q) => q.key);
const newcomer: Answers = { is_new: IS_NEW_YES };
const settled: Answers = { is_new: IS_NEW_NO };

/* ------------------------------------------------------------- ordering --- */

describe("question order", () => {
  test("name is first", () => {
    assert.equal(QUESTIONS[0].key, "name");
  });

  test("are you new to the city is SECOND, right after the name", () => {
    assert.equal(QUESTIONS[1].key, "is_new");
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
    assert.equal(i, 4, "name, is_new, moved_from, arrived_on, then about_you");
  });

  test("it is asked exactly once", () => {
    assert.equal(QUESTIONS.filter((q) => q.key === "about_you").length, 1);
  });

  test("every question whose answer is read later comes after it is set", () => {
    const order = QUESTIONS.map((q) => q.key);
    assert.ok(order.indexOf("has_place") < order.indexOf("housing_budget"));
    assert.ok(order.indexOf("about_you") < order.indexOf("weekends"));
  });
});

/* ------------------------------------------------------------ mandatory --- */

describe("the six mandatory questions", () => {
  test("exactly six, and they are the right six", () => {
    assert.deepEqual(
      MANDATORY_KEYS,
      ["name", "is_new", "moved_from", "arrived_on", "about_you", "looking_for"],
    );
  });

  test("they all come first, before anything optional", () => {
    const order = keys(newcomer);
    for (const k of MANDATORY_KEYS) {
      assert.ok(order.indexOf(k) < 6, `${k} is in the first six`);
    }
  });

  test("tell us about yourself is mandatory, and is the fifth", () => {
    assert.equal(questionByKey("about_you")!.mandatory, true);
    assert.equal(keys(newcomer).indexOf("about_you"), 4);
  });

  test("it is mandatory for someone settled too, one step earlier", () => {
    // name, is_new, arrived_on, about_you: no 'where did you move from'.
    assert.ok(keys(settled).includes("about_you"));
    assert.equal(keys(settled).indexOf("about_you"), 3);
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
    assert.ok(forSettled.some((o) => /years/.test(o)));
  });
});

/* ------------------------------------------------------------ branching --- */

describe("new or settled changes the flow", () => {
  test("a settled person is not asked the newcomer questions", () => {
    const k = keys(settled);
    for (const skip of ["moved_from", "has_place", "moved_reason", "stay_length", "moved_with", "housing_budget"]) {
      assert.ok(!k.includes(skip), `${skip} should not be asked`);
    }
  });

  test("a settled person IS still asked who they are and how to reach them", () => {
    const k = keys(settled);
    for (const ask of ["name", "is_new", "arrived_on", "about_you", "home_area", "gender", "helper_role"]) {
      assert.ok(k.includes(ask), `${ask} should be asked`);
    }
  });

  test("housing budget is skipped once they have a place", () => {
    assert.ok(keys({ ...newcomer, has_place: "Not yet" }).includes("housing_budget"));
    assert.ok(!keys({ ...newcomer, has_place: "Yes" }).includes("housing_budget"));
  });

  test("a settled person has a noticeably shorter flow", () => {
    assert.ok(keys(settled).length < keys(newcomer).length - 4);
  });
});

/* -------------------------------------------------------- why did you move */

describe("why did you move", () => {
  const q = questionByKey("moved_reason")!;

  test("'Something else' demands a written reason", () => {
    assert.equal(q.needsDetailWhen, "Something else");
    assert.ok(q.detailPrompt && q.detailPrompt.length > 0);
  });

  test("the other options do not", () => {
    for (const o of ["A job", "A transfer", "Studies"]) {
      assert.notEqual(q.needsDetailWhen, o);
    }
  });

  test("it is only asked of someone new", () => {
    assert.ok(keys(newcomer).includes("moved_reason"));
    assert.ok(!keys(settled).includes("moved_reason"));
  });
});

/* ------------------------------------------------------- meeting people --- */

describe("how easily do you talk to new people", () => {
  const q = questionByKey("meeting_people")!;

  test("it offers labels, not a 1-to-5 scale", () => {
    assert.equal(q.type, "choice");
    assert.ok(q.options && q.options.length >= 3);
    for (const o of q.options!) {
      assert.ok(!/^\d$/.test(o), `"${o}" must not be a bare number`);
    }
  });

  test("the labels say something a person would recognise", () => {
    assert.deepEqual(q.options, [
      "I find it easy",
      "It depends on the day",
      "I'd rather be introduced",
      "I mostly keep to myself",
    ]);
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
  /* Covers all seven topics the prompt asks about. The bias is towards
     asking, so a fixture that misses one must still see that question. */
  const RICH =
    "I moved here for work. Weekdays are office and the gym early. Weekends I like a quiet café " +
    "where I can read. With a free evening I'd usually read or walk. I'm not vegetarian. " +
    "Filter coffee, no sugar. I'm quite introverted. I'm hoping to find a couple of regular places.";

  test("a rich answer covers every topic the prompt asked for", () => {
    const covered = coveredTopics(RICH);
    for (const k of Object.keys(COVERS)) {
      assert.ok(covered.includes(k), `expected "${k}" to be covered`);
    }
  });

  test("and those questions then disappear from the flow", () => {
    const before = keys(newcomer);
    const after = keys({ ...newcomer, about_you: RICH });
    for (const k of Object.keys(COVERS)) {
      assert.ok(before.includes(k), `${k} is asked without the rich answer`);
      assert.ok(!after.includes(k), `${k} is NOT asked after the rich answer`);
    }
    assert.equal(before.length - after.length, Object.keys(COVERS).length);
  });

  test("a sparse answer covers nothing, so nothing is skipped", () => {
    const sparse = "I am 27 and I work in software.";
    assert.deepEqual(coveredTopics(sparse), []);
    assert.equal(keys({ ...newcomer, about_you: sparse }).length, keys(newcomer).length);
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
    for (const k of Object.keys(COVERS)) {
      assert.ok(
        ABOUT_YOU_CHIPS.some((c) => c.key === k),
        `topic "${k}" needs a chip, or nobody asks for it`,
      );
    }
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

  test("the private questions are marked as never shown", () => {
    for (const k of ["gender", "age_band"]) {
      const q = questionByKey(k)!;
      assert.equal(q.group, "private");
      assert.match(q.help!, /never shown/i);
    }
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

  test("picking from the list passes; a made-up or half-typed place does not", () => {
    assert.equal(v("Pune, Maharashtra"), null);
    assert.ok(v("Narnia"), "an invented city must not be stored");
    assert.ok(v("Pune"), "a city without the state is not a pick yet");
    assert.match(v("Narnia"), /pick/i);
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

  test("the suggestions read the person's own answer back to them", () => {
    const s = suggestFor("I love a quiet café where I can read. Weekends I cycle.");
    assert.ok(s.some((x) => /quiet café/i.test(x)), "a café person is offered a café");
    assert.ok(s.some((x) => /park or a walk/i.test(x) || /gym or a class/i.test(x)), "a cyclist is offered something outdoors");
  });

  test("a sparse answer still gets a way to start", () => {
    const s = suggestFor("");
    assert.ok(s.length >= 2, "never an empty list of starting points");
    assert.ok(s.length <= 3, "never a wall of chips");
  });
});
