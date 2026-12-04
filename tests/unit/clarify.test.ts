/* The onboarding clarifier: free text mapped back to structured fields, and
 * the one deep-dive follow-up an answer owes when it covers a topic but
 * leaves the stored value unpinned.
 *
 * Run: node --test tests/unit/clarify.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { MULTI_SEP, joinedMulti, type Answers } from "../../src/frontend/lib/onboarding.ts";
import { coveredBy } from "../../src/frontend/lib/coverage.ts";
import {
  areasIn, drinkIn, eatingIn, extractFields, mergeExtractions, movedWithIn, notedLines, reAsksAnswered, sanitizeExtracted,
  validSkips, type UpcomingQuestion,
} from "../../src/frontend/lib/clarify.ts";
import { getAreas, resetAreasForTests, setActiveCity, setAreaFetcherForTests } from "../../src/frontend/lib/areas.ts";

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): knownAreaNames() is the ACTIVE city's RUNTIME list now,
   not the old static seed union. Bengaluru's list is warm for the whole
   suite: an empty fetch is still a fetch, and the merge keeps the
   continuity areas, which are real Bengaluru names with real
   positions. The first test re-warms Mumbai and hands the module back
   the same way after. */
setAreaFetcherForTests(async () => []);
await getAreas();

describe("areas of the ACTIVE city pin from free text (the Mumbai run, 2026-12-03)", () => {
  test("a runtime area of the active city is pinned, and the gap follow-up stays away", async () => {
    /* Her run: she wrote "Andheri" while setting up in Mumbai. The seed
       list is Bengaluru's, so nothing pinned and Ally asked the area
       again on the next screen. areasIn must read the city's own list. */
    setActiveCity("city-mum");
    setAreaFetcherForTests(async () => [{ osmId: 4242, name: "Andheri", lat: 19.11, lng: 72.86 }]);
    await getAreas();
    assert.deepEqual(areasIn("About my place: I live in Andheri"), ["Andheri"]);
    const extracted = extractFields("About my place: I live in Andheri", {});
    assert.equal(extracted.home_area, "Andheri");
    /* The areas module is process-wide state: hand it back the way the
       other suites expect it (Bengaluru, no injected fetcher) - and warm
       Bengaluru again, because a cold cache pins nothing now. */
    resetAreasForTests();
    setAreaFetcherForTests(async () => []);
    await getAreas();
  });
});

describe("a model claim is not the person's words (the non-veg pin, 2026-12-03)", () => {
  test("a food label the answer text does not support is dropped from the MODEL pass", () => {
    /* Her run: she never mentioned meat, the model claimed "Non-veg, red
       meat too", and it landed on her profile because being in the
       allowed list was enough. Now the model pass keeps a food label
       only when the deterministic read of the SAME text finds it. */
    const raw = { food_veg: ["Non-veg, red meat too"] };
    const modelOut = sanitizeExtracted(raw, {}, "mistral",
      "I love dal and curd rice, and I go out with women");
    assert.equal(modelOut.food_veg, undefined, "an unsupported model claim pins nothing");
    /* And the same words DO pin when the person actually said them. */
    const said = sanitizeExtracted({ food_veg: ["Non-veg, red meat too"] }, {},
      "mistral", "I eat mutton and beef, so non-veg, red meat too");
    assert.ok(said.food_veg?.includes("Non-veg, red meat too"), "a supported claim pins");
    /* The rules pass is built from the text, so it is trusted as before. */
    const rulesOut = sanitizeExtracted({ food_veg: ["Veg only"] }, {}, "rules", "");
    assert.equal(rulesOut.food_veg, "Veg only");
  });

  test("\"I can go out with women\" answers the meeting-people question", () => {
    assert.ok(coveredBy("I can go out with women", "open_to_meet"),
      "going out with people IS meeting them, in the person's own words");
  });
});

/* ------------------------------------------------------- extraction --- */

describe("areas in free text", () => {
  test("a named area is found", () => {
    assert.deepEqual(areasIn("I found a flat in Koramangala"), ["Koramangala"]);
  });

  test("several areas, in catalogue order, never twice", () => {
    assert.deepEqual(areasIn("Whitefield or HSR Layout, maybe Whitefield again"), ["HSR Layout", "Whitefield"]);
  });

  test("no area, no match — 'Not sure yet' is not an area", () => {
    assert.deepEqual(areasIn("haven't picked the area yet, not sure yet"), []);
  });

  test("an area name inside another word does not count", () => {
    assert.deepEqual(areasIn("I stay near Jayanagar metro"), ["Jayanagar"]);
    assert.deepEqual(areasIn("Marathahallikere is a lake"), []);
  });
});

describe("eating preferences in free text", () => {
  test("vegetarian stances map to the stored labels", () => {
    assert.deepEqual(eatingIn("I'm a pure vegetarian"), ["Veg only"]);
    assert.deepEqual(eatingIn("eggs are fine, no meat"), ["Eggitarian"]);
    assert.deepEqual(eatingIn("I eat chicken and fish"), ["Chicken and fish, no red meat"]);
    assert.deepEqual(eatingIn("mutton and beef, no problem"), ["Non-veg, red meat too"]);
  });

  test("several at once, and cuisines too", () => {
    assert.deepEqual(eatingIn("eggitarian, mostly North Indian at home"), ["Eggitarian", "North Indian"]);
  });

  test("food mentioned without a stance matches nothing", () => {
    assert.deepEqual(eatingIn("I love food, I eat everything"), []);
    /* The coffee or tea already said is pre-selected on the eating
       question too (PM report 2026-12-03: "Why is coffee lover not
       selected although I mentioned earlier I love coffee?"). */
    assert.deepEqual(eatingIn("Coffee or tea: I am a coffee perso"), ["Coffee lover"]);
    assert.deepEqual(eatingIn("I'm a tea person"), ["Tea lover"]);
    assert.deepEqual(eatingIn("I love green tea"), ["Green tea"], "specific, not the plain lover");
    assert.deepEqual(eatingIn("black coffee, no sugar"), ["Black coffee"]);
    /* A refusal names the drink and pins nothing. */
    assert.deepEqual(eatingIn("I don't drink coffee"), []);
  });
});

describe("drink styles in free text", () => {
  test("specific styles win over the plain word", () => {
    assert.equal(drinkIn("black coffee, no sugar"), "Black coffee");
    assert.equal(drinkIn("filter coffee is the best"), "Filter coffee");
    assert.equal(drinkIn("green tea mostly"), "Green tea");
    assert.equal(drinkIn("chai twice a day"), "Chai");
  });

  test("a plain coffee or tea still maps", () => {
    assert.equal(drinkIn("just coffee"), "Coffee");
    assert.equal(drinkIn("tea in the evening"), "Tea");
  });

  test("none of it is an answer too", () => {
    assert.equal(drinkIn("I don't drink coffee"), "None");
  });

  test("no drink mentioned, no match", () => {
    assert.equal(drinkIn("water is fine"), null);
  });

  /* PM report 2026-12-04: "I had mentioned that I am tea person. Why is
     coffee question prompted?" — the live answer echoed the question's own
     label ("Coffee or tea:") and the bare word coffee won the first match.
     The affirmed drink now beats a merely named one. */
  test("the drink the person AFFIRMS beats a drink they merely name", () => {
    assert.equal(drinkIn("Coffee or tea: I am a tea person"), "Tea");
    assert.equal(drinkIn("Coffee or tea: I am tea person"), "Tea");
    assert.equal(drinkIn("Coffee or tea: I'm a coffee person"), "Coffee");
  });

  test("a refused drink never chooses the drink", () => {
    assert.equal(drinkIn("I don't drink coffee, I'm a tea person"), "Tea");
    assert.equal(drinkIn("not a coffee person, tea all the way"), "Tea");
    assert.equal(drinkIn("I don't like coffee, chai is my thing"), "Chai");
    assert.equal(drinkIn("no coffee for me, I take tea"), "Tea");
  });
});

describe("extractFields", () => {
  test("a rich answer fills every field it pins", () => {
    const out = extractFields(
      "I found a flat in Koramangala. I'm vegetarian, filter coffee no sugar. I speak Hindi and English.",
      {}
    );
    assert.equal(out.home_area, "Koramangala");
    assert.equal(out.food_veg, "Veg only");
    assert.equal(out.food_drink, "Filter coffee");
    assert.equal(out.languages, joinedMulti(["English", "Hindi"]));
  });

  test("an already-answered field is never overwritten", () => {
    const answers: Answers = { home_area: "Indiranagar" };
    const out = extractFields("I'm staying in Koramangala with a friend", answers);
    assert.equal(out.home_area, undefined);
  });

  test("text that pins nothing returns empty", () => {
    assert.deepEqual(extractFields("just moved here, finding my feet", {}), {});
  });
});

/* ------------------------------------ the follow-up, retired (PM rule 2026-12-04) --- */

/* PM rule 2026-12-04: "NO QUESTION SHOULD BE DETERMINISTIC FOLLOWUP.
   ENSURE THAT EVERY QUESTION AND ANSWER IS REVIEWED BY AI BEFORE THE NEXT
   QUESTION OR LATER QUESTION OR FOLLOW UP QUESTION SURFACES." The
   deterministic deep-dive (followUpFor) is deleted: only the /api/clarify
   model review may propose a follow-up question, and when the review
   cannot answer, nothing is asked. */
describe("no deterministic follow-up exists to surface (PM rule 2026-12-04)", () => {
  test("the module exports no follow-up writer at all", async () => {
    const mod = await import("../../src/frontend/lib/clarify.ts");
    assert.equal("followUpFor" in mod, false, "a deterministic follow-up writer must not exist to be wired back in");
  });
});

/* -------------------------------------------------------- the notices --- */

describe("notedLines", () => {
  test("each filled field gets one plain line", () => {
    const lines = notedLines({ home_area: "Koramangala", food_veg: "Veg only" });
    assert.equal(lines.length, 2);
    assert.match(lines[0], /staying in Koramangala/);
  });

  test("nothing extracted, nothing to say", () => {
    assert.deepEqual(notedLines({}), []);
  });

  /* PM report 2026-12-04: "**Ally noted a few things from what you said.**
     What you eat: Tea lover. Your coffee." — a drink label listed under
     "What you eat", and the drink line a bare fragment. */
  test("a drink label is never listed under what you eat", () => {
    const lines = notedLines({ food_veg: "Tea lover" } as Partial<Answers>);
    assert.deepEqual(lines, [], "a drink label is not an eating line");
  });

  test("real eating labels print, drink labels among them do not", () => {
    const lines = notedLines({ food_veg: `Veg only${MULTI_SEP}Tea lover` } as Partial<Answers>);
    assert.deepEqual(lines, ["What you eat: Veg only."]);
  });

  test("the drink line reads like the review screen, never a fragment", () => {
    assert.deepEqual(notedLines({ food_drink: "Tea" } as Partial<Answers>), ["To drink, tea."]);
    assert.deepEqual(notedLines({ food_drink: "Black coffee" } as Partial<Answers>), ["To drink, black coffee."]);
    assert.deepEqual(notedLines({ food_drink: "None" } as Partial<Answers>), ["To drink, you have no coffee or tea."]);
    for (const line of notedLines({ food_drink: "Filter coffee" } as Partial<Answers>)) {
      assert.ok(!/^Your /.test(line), "never the bare fragment again");
    }
  });

  test("a follow-up that re-asks an answered field is a duplicate (PM 2026-12-03)", () => {
    /* Her rule: "if it already has an answer, a duplicate follow-up
       question should not appear." The model's free-text question is
       checked against the answers; a question on an answered topic is a
       duplicate, whatever phrased it. */
    const answered = {
      home_area: "Koramangala", profession: "I work as a content writer",
      food_veg: "Veg only", marital_status: "Single",
    } as Answers;
    assert.ok(reAsksAnswered("Which area are you staying in?", answered));
    assert.ok(reAsksAnswered("What exactly do you do for work?", answered));
    assert.ok(reAsksAnswered("Are you veg or non-veg?", answered));
    assert.ok(reAsksAnswered("Single or married?", answered));
    /* Unanswered topics stay askable, and so do questions that touch
       no answered topic at all. */
    assert.ok(!reAsksAnswered("Which area are you staying in?", { profession: "I work as a content writer" } as Answers));
    assert.ok(!reAsksAnswered("What are you passionate about?", answered));
    assert.ok(!reAsksAnswered("And how do you take your coffee?", answered));
    /* Word boundaries: "many" must not trip the gender "man". */
    assert.ok(!reAsksAnswered("There are many places nearby - anything else?", answered));
  });

  test("the model may now pin the fields it was never asked about (PM 2026-12-03)", () => {
    /* Her question: the key was set, the model read the answer, but the
       schema never carried profession, native place or passion - so the
       model could not say what it read. Now it can, and a claim backed
       by the person's own words is stored in their words. */
    const out = sanitizeExtracted(
      {
        home_area: [], food_veg: [], languages: [], food_drink: null,
        profession: "I work as a content writer",
        native_place: "Lucknow",
        passion: "photography",
        weekends: null, hopes: null,
        marital_status: "Single", gender: null,
        distress: false, follow_up: null, skip_questions: [],
      },
      {},
      "mistral",
      "What I do: I am a content writer. I'm originally from Lucknow, and I'm passionate about photography. I'm single.",
    );
    assert.equal(out.profession, "I work as a content writer");
    assert.equal(out.native_place, "Lucknow");
    assert.equal(out.passion, "photography");
    assert.equal(out.marital_status, "Single");
  });

  test("an unsupported model claim is dropped, exactly like the food labels", () => {
    /* The model proposes "product manager" from an answer that never
       says it, marital status the text never states: nothing is stored,
       and the questions ask instead. */
    const out = sanitizeExtracted(
      {
        home_area: [], food_veg: [], languages: [], food_drink: null,
        profession: "I work as a product manager",
        native_place: null, passion: null, weekends: null, hopes: null,
        marital_status: "Married", gender: null,
        distress: false, follow_up: null, skip_questions: [],
      },
      {},
      "mistral",
      "What I do: I am a content writer.",
    );
    assert.equal(out.profession, undefined, "claim without support is dropped");
    assert.equal(out.marital_status, undefined, "label the text never said is dropped");
  });

  test("the model's picks and the rules' pins merge, rules winning their keys (PM 2026-12-03)", () => {
    /* Her question: "isn't AI evaluating all the previous answers?" The
       answer is both passes run. The model adds a structured pick the
       rules missed; the rules pin the free-text fields; a key both claim
       keeps the deterministic, text-supported value. */
    const model = { home_area: "Indiranagar", languages: "English" };
    const rules = extractFields("What I do: I am a content writer. I'm staying in Koramangala.", {});
    const merged = mergeExtractions(model, rules);
    assert.equal(merged.languages, "English", "the model adds what the rules missed");
    assert.equal(merged.home_area, "Koramangala", "the same claim from both keeps the deterministic value");
    assert.equal(merged.profession, "I work as a content writer", "free-text pins survive the model being on");
    assert.equal(merged.occupation, "Working professional");
  });

  test("a stated profession answers the occupation question (PM 2026-12-03)", () => {
    /* Her report: "I already specified I am a content writer - why was I
       asked whether I am working professional, student, etc.?" The chip
       answer pins the profession; the occupation LABEL is derived from
       it, so the label question never appears. */
    const out = extractFields("What I do: I am a content writer. I'm passionate about gardening.", {});
    assert.equal(out.profession, "I work as a content writer");
    assert.equal(out.occupation, "Working professional");

    /* The map still decides when the profession names a label. */
    const out2 = extractFields("What I do: I'm a freelance writer.", {});
    assert.equal(out2.occupation, "Freelancer");
    const out3 = extractFields("What I do: I'm a student.", {});
    assert.equal(out3.occupation, "Student");
  });

  test("no line carries a \"noted\" or \"already answered\" tail (PM 2026-12-03)", () => {
    const lines = notedLines({
      home_area: "Koramangala",
      anchor_address: "the office in Whitefield",
      food_veg: "Non-veg, red meat too",
      food_drink: "Coffee lover",
      languages: "English",
      marital_status: "Single",
      occupation: "Product Manager",
      gender: "Woman",
      open_to_meet: "yes",
      moved_reason: "Work",
      profession: "I work as a content writer",
      native_place: "Lucknow",
      passion: "photography",
      absolute_nos: "smoking",
    });
    assert.ok(lines.length > 0);
    for (const l of lines) {
      assert.ok(!/noted/i.test(l), `line still says noted: ${l}`);
      assert.ok(!/already answered/i.test(l), `line still says already answered: ${l}`);
      assert.ok(!/private as always/i.test(l), `line still says private as always: ${l}`);
    }
  });
});

/* ------------------------------------- the follow-up reply, end to end --- */

describe("the follow-up reply maps back to the field", () => {
  test("a one-word reply pins the area", () => {
    /* What saveFollowUp does: append to the answer, then extract. */
    const answer = "I'm staying at a PG near my office for now";
    const merged = `${answer} Koramangala`;
    const out = extractFields(merged, {});
    assert.equal(out.home_area, "Koramangala");
  });

  test("a food reply pins the eating preference", () => {
    const out = extractFields("veg only, and I cook North Indian at home", {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "North Indian"]));
    /* And the chip's own words carry onto the eating question's options:
       her full answer mentions coffee, so "Coffee lover" rides along. */
    const hers = extractFields(
      "Food: I love non-veg and Indian food. Coffee or tea: I am a coffee perso.",
      {},
    );
    assert.ok(hers.food_veg?.split(MULTI_SEP).includes("Coffee lover"), hers.food_veg);
    /* The day-topics the chips asked for are pinned into their fields,
       so the Profile never says "not set yet" for an answered thing
       (PM report 2026-12-03: her Weekends and Goals rows were empty
       although she had answered them in the chips). */
    const days = extractFields(
      "Weekends, I like to take a nap A free evening for me is a coffee evening. " +
      "What I'm hoping for here: It is to sort my logistics and settle.",
      {},
    );
    assert.equal(days.weekends, "I like to take a nap");
    assert.equal(days.hopes, "It is to sort my logistics and settle");
    /* Never over a field the person answered on its own question. */
    const kept = extractFields("Weekends, I like to take a nap", { weekends: "I go out" });
    assert.equal(kept.weekends, undefined);
  });

  test("a skip leaves the gap open but nothing invented", () => {
    const answers: Answers = {};
    assert.deepEqual(extractFields("", answers), {});
  });

  test("every extracted area is one Ally stores", async () => {
    const stored = (await getAreas()).map((a) => a.name);
    for (const area of areasIn("HSR Layout, Indiranagar, Jayanagar, Whitefield")) {
      assert.ok(stored.includes(area));
    }
  });

  test("multi fields use the multi separator, never a comma", () => {
    const out = extractFields("HSR Layout or Whitefield", {});
    assert.ok(out.home_area!.includes(MULTI_SEP));
    assert.ok(!out.home_area!.includes(","));
  });
});

/* ------------------------------------------ model output, made safe to store --- */

describe("sanitizeExtracted", () => {
  test("values that match a stored option are kept, others are dropped", () => {
    const raw = {
      home_area: ["Koramangala", "Narnia"],
      food_veg: ["Veg only", "I eat everything"],
      languages: ["Hindi", "Klingon"],
    };
    const out = sanitizeExtracted(raw, {});
    assert.equal(out.home_area, "Koramangala");
    assert.equal(out.food_veg, "Veg only");
    assert.equal(out.languages, "Hindi");
  });

  test("the model never overwrites a field the person already answered", () => {
    const out = sanitizeExtracted({ home_area: ["Whitefield"] }, { home_area: "Indiranagar" });
    assert.equal(out.home_area, undefined);
  });

  test("free text is stripped of markup and capped", () => {
    const out = sanitizeExtracted(
      { food_drink: "<script>chai</script> with `extra` **sugar** " + "x".repeat(200) },
      {}
    );
    assert.ok(out.food_drink!.length <= 120);
    assert.ok(!/[<>`*_]/.test(out.food_drink!));
    assert.match(out.food_drink!, /^scriptchai\/script with extra sugar x+$/);
  });

  test("garbage in, empty object out — never a crash, never a guess", () => {
    assert.deepEqual(sanitizeExtracted(null, {}), {});
    assert.deepEqual(sanitizeExtracted("hello", {}), {});
    assert.deepEqual(sanitizeExtracted({ home_area: "HSR Layout" }, {}), {});
    assert.deepEqual(sanitizeExtracted({ home_area: {}, food_veg: 3 }, {}), {});
  });

  test("multi fields join with the multi separator", () => {
    const out = sanitizeExtracted({ food_veg: ["Veg only", "Jain food"] }, {});
    assert.equal(out.food_veg, joinedMulti(["Veg only", "Jain food"]));
  });
});

/* ------------------------------------ screening the upcoming wired questions --- */

const UPCOMING: UpcomingQuestion[] = [
  { key: "has_place", prompt: "Have you found a place to stay yet?", mandatory: false },
  { key: "home_area", prompt: "What areas are you planning to stay at?", mandatory: false },
  { key: "weekends", prompt: "How do you like to spend a weekend?", mandatory: false },
  { key: "languages", prompt: "Which languages do you speak? Pick all that fit.", mandatory: false },
  { key: "age_band", prompt: "Which age group do you fall in?", mandatory: false },
  { key: "checkin_ok", prompt: "Will you be OK if we check with you via WhatsApp or email?", mandatory: false },
  { key: "about_you", prompt: "Tell us something about yourself", mandatory: true },
];

describe("validSkips", () => {
  /* Every call passes the person's answer: a skip is grounded in what
     they actually said, never the model's judgment alone (2026-12-03). */
  test("a skip is honored only for a real, skippable, covered question", () => {
    assert.deepEqual(
      validSkips(["weekends", "languages"], UPCOMING, "Weekends, I like to read. I speak Hindi and English."),
      ["weekends", "languages"]
    );
  });

  test("an unmentioned topic grounds nothing — the model proposes, the rules decide", () => {
    /* "About a place: NA NA" is a chip tapped and left empty. The model
       may still name housing as covered; the rules refuse, and the wired
       questions are asked later as usual. */
    const withHousing: UpcomingQuestion[] = [
      ...UPCOMING,
      { key: "housing", prompt: "Do you have a place to stay?", mandatory: false },
      { key: "where_you_live", prompt: "Where are you staying?", mandatory: false },
    ];
    assert.deepEqual(
      validSkips(["housing", "where_you_live"], withHousing, "About a place: NA NA"),
      []
    );
  });

  test("a real housing answer grounds the housing skip", () => {
    const withHousing: UpcomingQuestion[] = [
      ...UPCOMING,
      { key: "housing", prompt: "Do you have a place to stay?", mandatory: false },
    ];
    assert.deepEqual(
      validSkips(["housing"], withHousing, "I found a flat in Koramangala"),
      ["housing"]
    );
  });

  test("never a mandatory question — that is the PM's decision, not the model's", () => {
    assert.deepEqual(validSkips(["about_you", "weekends"], UPCOMING, "Weekends, I like to read."), ["weekends"]);
  });

  test("never a question that is not in the upcoming list", () => {
    assert.deepEqual(validSkips(["moved_from", "nonsense", "languages"], UPCOMING, "I speak Hindi"), ["languages"]);
  });

  test("never a private or preference question — the over-skip guard (2026-12-03)", () => {
    /* The live model named the whole catalogue as "already covered",
       including questions no free-text answer can state. Those keys are
       dropped here, whatever the model proposes: age group, spend, the
       check-in consent, how to address you. */
    assert.deepEqual(validSkips(["age_band", "checkin_ok"], UPCOMING, "I speak Hindi and English"), []);
  });

  test("never a situational question — irrelevance there is a rule, not a judgment", () => {
    /* has_place for a settled resident is removed by the catalogue's own
       appliesWhen; a model naming it is second-guessing the rule, and the
       flow's notice would list a question the person needed. */
    assert.deepEqual(validSkips(["has_place", "home_area"], UPCOMING, "I found a flat in Koramangala"), []);
  });

  test("duplicates collapse, garbage in is empty out", () => {
    assert.deepEqual(validSkips(["weekends", "weekends"], UPCOMING, "Weekends, I like to read."), ["weekends"]);
    assert.deepEqual(validSkips("weekends", UPCOMING, "Weekends"), []);
    assert.deepEqual(validSkips(null, UPCOMING, "Weekends"), []);
    assert.deepEqual(validSkips(undefined, UPCOMING, "Weekends"), []);
  });
});

/* --------------------------- the whole-person set, read by rules only (2026-12-03) --- */

import {
  anchorIn, maritalIn, nativePlaceIn, nosIn, occupationIn, openToMeetIn, passionIn, professionIn,
  reasonIn, genderIn,
} from "../../src/frontend/lib/clarify.ts";

describe("status, work and identity in free text", () => {
  test("single or married, stated or implied, and never overwritten by inference", () => {
    assert.equal(maritalIn("I'm single"), "Single");
    assert.equal(maritalIn("not married, and no plans"), "Single");
    assert.equal(maritalIn("I moved with my husband"), "Married");
    assert.equal(maritalIn("I am married"), "Married");
    assert.equal(maritalIn("divorced, if it matters"), null, "the stored options are Single/Married only");
    assert.equal(maritalIn("nothing to say"), null);
  });

  /* PM report 2026-12-04: "INCORRECT. --> \"You're single.\" // I had
     entered that I am married." Her answer was typed into the seeded
     control, so it echoed the question's own label: "Single or married:
     I'm married" — and the echoed "single" won the old first-match map.
     The status the person AFFIRMS now beats the label they echoed. */
  test("the echoed question label never overrides the affirmed status", () => {
    assert.equal(maritalIn("Single or married: I'm married"), "Married");
    assert.equal(maritalIn("Single or married: I'm single"), "Single");
    /* The pin and the "Ally noted" line both read Married, never Single. */
    const out = extractFields("Single or married: I'm married", {});
    assert.equal(out.marital_status, "Married");
    assert.deepEqual(notedLines(out), ["You're married."]);
  });

  test("a modifier \"single\" is never a marital status", () => {
    assert.equal(maritalIn("I am married, looking for a single room"), "Married");
    assert.equal(maritalIn("a single room near the office"), null);
    assert.equal(maritalIn("single parent, two kids"), null, "a single parent said nothing Ally stores as Single or Married");
  });

  test("what they do maps to the stored labels, several at once", () => {
    assert.deepEqual(occupationIn("I'm a working professional"), ["Working professional"]);
    assert.deepEqual(occupationIn("I work as a product manager"), ["Working professional"]);
    assert.deepEqual(occupationIn("a student at Christ College"), ["Student"]);
    assert.deepEqual(occupationIn("homemaker, and freelancing on the side"), ["Homemaker", "Freelancer"]);
    assert.deepEqual(occupationIn("not working right now, between jobs"), ["Currently not working"]);
    assert.deepEqual(occupationIn("retired last year"), ["Retired"]);
    assert.deepEqual(occupationIn("I read a lot"), []);
  });

  test("how to address them — woman and man, and never a guess beyond that", () => {
    assert.equal(genderIn("I'm a woman"), "Woman");
    assert.equal(genderIn("as a female engineer"), "Woman");
    assert.equal(genderIn("I'm a man"), "Man");
    assert.equal(genderIn("I'm vegetarian"), null, "'vegetarian' is not a gender");
    assert.equal(genderIn("prefer not to say anything"), null, "'Other' and 'prefer not to say' are never guessed");
  });

  test("open to meeting: a gender preference ONLY, never a job description", () => {
    assert.equal(openToMeetIn("I'm open to meeting new people"), "Yes, open to both");
    /* Work words in the answer are read, not stored: the choice is gender only. */
    assert.equal(
      openToMeetIn("I'd prefer to meet women who are working professionals"),
      "Yes, preferably women"
    );
    assert.equal(openToMeetIn("preferably men working in offices"), "Yes, preferably men");
    assert.equal(openToMeetIn("I'm open to meeting either men or women"), "Yes, open to both");
    assert.equal(openToMeetIn("open to meeting both"), "Yes, open to both");
    assert.equal(openToMeetIn("not right now, I keep to myself"), "Not right now");
    assert.equal(openToMeetIn("nothing about people here"), null);
  });

  test("why they moved, in the words of the wired options", () => {
    assert.equal(reasonIn("I moved here for work"), "I moved for a job");
    assert.equal(reasonIn("transferred by my company"), "I moved for a job");
    assert.equal(reasonIn("I came here for my studies"), "I moved for my studies");
    assert.equal(reasonIn("just travelling through for a while"), "I'm here on a staycation or travelling");
    assert.equal(reasonIn("I moved because my family is here"), null, "'something else' is never guessed");

    /* PM report 2026-12-04: "Why was this question asked? I already
       informed in the earlier screen that I moved as my husband was
       transferred." The transfer was said but not read: a spouse's posting
       or transfer is a job reason, and the deep-dive must never re-ask a
       reason the answer already gave. */
    test("every transfer phrasing is a job reason, so the reason deep-dive never re-asks", () => {
      assert.equal(reasonIn("I moved as my husband was transferred"), "I moved for a job");
      assert.equal(reasonIn("I moved because of my husband's posting"), "I moved for a job");
      assert.equal(reasonIn("my husband got posted here"), "I moved for a job");
      assert.equal(reasonIn("his transfer brought us here"), "I moved for a job");
      assert.equal(reasonIn("posted to Bengaluru last month"), "I moved for a job");
      /* The reason stated, the pin lands and the deep-dive stays away. */
      const answers = { is_new: "Yes, I'm new here" } as Answers;
      assert.equal(extractFields("I moved because of my husband's posting", answers).moved_reason, "I moved for a job");
      /* A place that merely sounds like one ("post office") pins nothing. */
      assert.equal(reasonIn("the post office near my house is great"), null);
    });
  });

  test("their work, passion, dislikes and native place, in their own words", () => {
    assert.equal(professionIn("I work as a product manager"), "I work as a product manager");
    assert.equal(professionIn("my job is teaching maths"), "I work as teaching maths");
    assert.equal(professionIn("I study at Christ College"), null);
    assert.equal(passionIn("I'm passionate about reading and long treks"), "reading and long treks");
    assert.equal(passionIn("my hobbies are badminton and sketching"), "badminton and sketching");
    /* One question, several sentence shapes: every clause is kept. */
    assert.equal(passionIn("I'm passionate about gardening. Hobbies include painting."), "gardening and painting");
    /* The chip starter (2026-12-03): the clause after the colon is pinned. */
    assert.equal(passionIn("My hobbies and passions: gardening and painting"), "gardening and painting");
    /* The chip's own shape (PM report 2026-12-03: she said "What I do:
       I'm a content writer" and was still asked what exactly she does). */
    assert.equal(professionIn("What I do: I'm a content writer."), "I work as a content writer");
    assert.equal(professionIn("What I do: I work as a product manager"), "I work as a product manager");
    assert.equal(professionIn("What I do: I don't know yet"), null, "an unsure answer pins nothing");
    assert.equal(passionIn("Hobbies include painting"), "painting");
    assert.equal(passionIn("for fun, I play badminton"), "badminton");
    assert.equal(passionIn("I'm passionate about painting. Hobbies include painting."), "painting", "said once, not twice");
    /* The office: a PLACE, never a profession and never where they live. */
    assert.equal(anchorIn("my office is in Whitefield"), "Whitefield");
    assert.equal(anchorIn("My office is in Koramangala"), "Koramangala");
    assert.equal(anchorIn("i work in Indiranagar"), "Indiranagar");
    assert.equal(anchorIn("I'm staying in HSR Layout"), null, "where they live is not where they work");
    /* PM rule 2026-12-04 retired the deterministic deep-dive that used to
       probe an unpinned anchor ("Loweer Parel" - a typo - pinned nothing).
       The rules still pin what they can read; anything they cannot is left
       for the model's review to ask about, or nothing is asked. */
    assert.equal(anchorIn("My office or college is in Loweer Parel"), null, "a typo grounds nothing");
    assert.equal(anchorIn("my office is in Whitefield"), "Whitefield", "a readable anchor pins without any follow-up");
    assert.equal(anchorIn("I work as a content writer"), null, "a profession is not a place");
    assert.equal(anchorIn("Work-wise, I am a content writer"), null);
    assert.equal(anchorIn("my office is in Narnia"), null, "a name the city does not have grounds nothing");
    assert.equal(nosIn("I hate crowded malls"), "I hate crowded malls");
    assert.equal(nosIn("strictly no loud bars"), "strictly no loud bars");
    /* The wired question stores "City, State" now, so free text is read
       into the same shape: a bare city the list knows gains its state. */
    assert.equal(nativePlaceIn("I'm originally from Lucknow"), "Lucknow, Uttar Pradesh");
    assert.equal(nativePlaceIn("my hometown is a village near Kochi"), "a village near Kochi");
    assert.equal(nativePlaceIn("no place like this one"), null);
    /* Her review payload (2026-12-03): chained chip answers, no
       punctuation, and the capture ran into the next chip - native_place
       was stored as "Patna About a place: I have moved to Mum". Every
       clause now cuts at the next chip starter. */
    assert.equal(
      nativePlaceIn("I'm originally from Patna About a place: I have moved to Mumbai."),
      "Patna, Bihar",
    );
    assert.equal(professionIn("What I do: I'm a content writer I'm passionate about gardening."),
      "I work as a content writer");
    assert.equal(passionIn("My hobbies and passions: gardening About my place: I'm staying in a PG"),
      "gardening");
  });
});

describe("extractFields: the whole-person fields", () => {
  test("a paragraph of who-they-are pins every field it states", () => {
    const out = extractFields(
      "I'm married, a working professional. I work as a product manager. I'm a woman, " +
      "originally from Lucknow. I'm passionate about trekking. I hate crowded malls. " +
      "I'm open to meeting new people, and I speak Hindi and English.",
      {}
    );
    assert.equal(out.marital_status, "Married");
    assert.equal(out.occupation, "Working professional");
    assert.equal(out.profession, "I work as a product manager");
    assert.equal(out.gender, "Woman");
    assert.equal(out.native_place, "Lucknow, Uttar Pradesh");
    assert.equal(out.passion, "trekking");
    assert.equal(out.absolute_nos, "I hate crowded malls");
    assert.equal(out.open_to_meet, "Yes, open to both");
    assert.equal(out.languages, joinedMulti(["English", "Hindi"]));
  });

  test("an already-answered field is never overwritten — the whole-person set too", () => {
    const answers: Answers = { marital_status: "Single", profession: "I work as a teacher" };
    const out = extractFields("I'm married, and I work as a product manager", answers);
    assert.equal(out.marital_status, undefined);
    assert.equal(out.profession, undefined);
  });

  test("nothing stated, nothing pinned", () => {
    assert.deepEqual(extractFields("just moved here, finding my feet", {}), {});
  });
});

describe("notedLines: the whole-person fields", () => {
  test("each whole-person field gets its own plain line, private ones included", () => {
    const lines = notedLines({
      marital_status: "Married",
      profession: "I work as a product manager",
      native_place: "Lucknow",
      gender: "Woman",
    });
    assert.equal(lines.length, 4);
    assert.ok(lines.some((l) => /married/.test(l)));
    assert.ok(lines.some((l) => /product manager/.test(l)));
    assert.ok(lines.some((l) => /Lucknow/.test(l)));
    assert.ok(lines.some((l) => /woman/.test(l)));
  });
});

import { followUpAskable } from "../../src/frontend/lib/clarify.ts";

describe("followUpAskable: a model follow-up is typed, never picked", () => {
  /* The live defect: the model wrote "Which languages do you speak? Pick
     all that fit." for the follow-up card, which shows a plain text box —
     a person reading it sees a question with no options to pick. Such a
     follow-up is dropped, and the deterministic pass asks the same gap in
     Ally's own voice instead. */

  test("a plain spoken question is askable as it stands", () => {
    assert.equal(followUpAskable("And which languages do you speak?"), true);
    assert.equal(followUpAskable("Whereabouts is that? An area name is plenty."), true);
  });

  test("wording that describes a chip form is not — the card has no chips", () => {
    assert.equal(followUpAskable("Which languages do you speak? Pick all that fit."), false);
    assert.equal(followUpAskable("Select all that apply"), false);
    assert.equal(followUpAskable("Choose from the list"), false);
    assert.equal(followUpAskable("Tap the ones you like"), false);
  });

  test("empty is never askable", () => {
    assert.equal(followUpAskable(""), false);
    assert.equal(followUpAskable("   "), false);
  });
});

/* PM report 2026-12-04: "Why is this question prompted? User already
   specified in a previous question that the user is moving because her
   husband shifted due to work" - the spouse's transfer says who is coming
   too, so the company question must never re-ask it. */
describe("movedWithIn: who is coming, read from the same words as the reason", () => {
  test("a spouse's transfer or posting is With family", () => {
    assert.equal(movedWithIn("I am moving because my husband shifted due to work"), "With family");
    assert.equal(movedWithIn("I moved as my husband was transferred"), "With family");
    assert.equal(movedWithIn("moving with my wife"), "With family");
    assert.equal(movedWithIn("I am relocating with my family"), "With family");
  });
  test("the other stored options pin too, joining later beating plain family", () => {
    assert.equal(movedWithIn("moving alone"), "On my own");
    assert.equal(movedWithIn("I came on my own"), "On my own");
    assert.equal(movedWithIn("I am shifting with friends"), "With friends");
    assert.equal(movedWithIn("my family will join me later"), "Family joining later");
    assert.equal(movedWithIn("my husband will join me in a few months"), "Family joining later");
  });
  test("a marital claim alone pins nothing - the spouse must be tied to the move", () => {
    assert.equal(movedWithIn("I am married"), null);
    assert.equal(movedWithIn("my husband likes cricket"), null);
  });
  test("the reading pins moved_with from her exact wording, with the reason", () => {
    const out = extractFields("I am moving because my husband shifted due to work", {} as never);
    assert.equal(out.moved_reason, "I moved for a job");
    assert.equal(out.moved_with, "With family");
  });
});

/* And the flow: the question is skipped only when the answer said it. */
describe("the company question is covered by the rich answer", () => {
  test("her wording skips the question", () => {
    assert.ok(coveredBy("I am moving because my husband shifted due to work", "moved_with"));
  });
  test("a marital claim alone does not", () => {
    assert.ok(!coveredBy("I am married", "moved_with"));
    assert.ok(!coveredBy("my husband likes cricket", "moved_with"));
  });
});

/* PM report 2026-12-04 ('User had selected many other food options in the
   later question which was NEVER CAPTURED. PLS FIX IT - "Food-wise, you
   love biryani."'): the coverage rule says anything that covers the eating
   question must pin a stored label, or the question must be asked. "I eat
   everything" pinned nothing yet covered the question, so the eating
   question was skipped and the value silently lost. */
describe("the eating question is never skipped by a phrase that pins nothing", () => {
  test("every phrase the food coverage regex matches pins a label", () => {
    const covering = [
      "I am a vegetarian", "I am vegan", "non-veg", "non-vegetarian",
      "eggitarian", "eggetarian", "jain food", "I eat meat", "meat eater",
      "eggs are fine",
    ];
    for (const phrase of covering) {
      assert.ok(coveredBy(phrase, "food_veg"), `${phrase} should cover`);
      assert.ok(eatingIn(phrase).length > 0, `${phrase} must pin a label, or it must not cover`);
    }
  });
  test("I eat everything asks the question instead of losing the answer", () => {
    assert.deepEqual(eatingIn("I eat everything"), []);
    assert.ok(!coveredBy("I love food, I eat everything", "food_veg"));
    assert.ok(!coveredBy("Food: I love biryani. I eat everything.", "food_veg"),
      "her exact case: the eating question is asked, the options are captured");
  });
});
