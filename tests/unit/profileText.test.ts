/* The profile text: the two review-screen summaries, pinned to natural
 * sentences. A label with a fragment after it ("Your weekends: napping
 * games") is form output, not a person - this test refuses it.
 *
 * Run: node --test tests/unit/profileText.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { backfillFromBlob, buildParagraphs, buildPublic, revoiceAboutYou } from "../../src/frontend/lib/profileText.ts";
import { NOT_ARRIVED_YET } from "../../src/frontend/lib/onboarding.ts";
import { ABOUT_YOU_CHIPS } from "../../src/frontend/lib/onboarding.ts";

/* The exact shape of the live complaint (2026-12-03): a working
   professional, an accountant, terse typed fragments everywhere. If
   composition ever regresses to label-and-fragment output, this is the
   fixture that catches it. */
const FRAGMENTS: Record<string, string> = {
  name: "Meha",
  is_new: "Yes, I'm new here",
  occupation: "Working professional",
  profession: "Accountant",
  free_time: "going out for coffee",
  food_veg: "South Indian",
  food_drink: "cold coffee",
  passion: "talk to people educated",
  looking_for: "A quiet café | company",
  weekdays: "office work only hindi",
  weekends: "napping games",
  hopes: "company nice one",
  meeting_people: "The planner - I like knowing what's next | Quiet and thoughtful - I need my own space, small groups, real conversations",
  absolute_nos: "malls",
};

describe("the private profile reads like a person wrote it", () => {
  const paragraphs = buildParagraphs(FRAGMENTS);
  const text = paragraphs.join("\n\n");

  test("every line is a sentence, never a label with a fragment after it", () => {
    for (const line of text.split(/\n+/).flatMap((p) => p.split(/(?<=\.)\s+/))) {
      if (!line.trim()) continue;
      assert.ok(!/:/.test(line), `no label-colon lines, got: "${line}"`);
      assert.ok(/[.!?]$/.test(line), `every line ends as a sentence: "${line}"`);
    }
  });

  test("the fragments from the live run, as natural sentences", () => {
    assert.ok(text.includes("You're a working professional."), text);
    assert.ok(text.includes("Work-wise, you're an accountant."), text);
    assert.ok(text.includes("A free evening for you is going out for coffee."), text);
    assert.ok(text.includes("Food-wise, you're south indian."), text);
    assert.ok(text.includes("And to drink, it's cold coffee."), text);
    assert.ok(text.includes("You're passionate about talk to people educated."), text);
    assert.ok(text.includes("Right now, you're looking for a quiet café and company."), text);
    assert.ok(text.includes("A typical weekday for you is office work only hindi."), text);
    assert.ok(text.includes("Your weekends are napping games."), text);
    assert.ok(text.includes("What would make your stay comfortable and memorable for you is company nice one."), text);
    assert.ok(text.includes("You'd describe yourself as the planner, quiet and thoughtful."), text);
    assert.ok(text.includes("Ally will never suggest malls."), text);
  });

  test("the grammar bug is gone: no \"looking for from Ally\"", () => {
    assert.ok(!text.includes("looking for from Ally"), text);
  });

  test("a dislike said as a sentence keeps its words, re-voiced", () => {
    const said = buildParagraphs({ ...FRAGMENTS, absolute_nos: "I hate crowded malls" });
    assert.ok(said.join(" ").includes("You hate crowded malls."), said.join(" "));
  });

  test("a profession said as a sentence is kept as the sentence it is", () => {
    const said = buildParagraphs({ ...FRAGMENTS, profession: "I work as a product manager" });
    assert.ok(said.join(" ").includes("You work as a product manager."), said.join(" "));
  });
});

describe("the public summary is the person's own voice, in sentences", () => {
  test("the fragments from the live run, naturally", () => {
    const text = buildPublic(FRAGMENTS);
    assert.ok(text.includes("Work-wise, I'm an accountant."), text);
    assert.ok(text.includes("I'm passionate about talk to people educated."), text);
    assert.ok(text.includes("Right now, I'm looking for a quiet café and company."), text);
    assert.ok(text.includes("I'd say I'm the planner, quiet and thoughtful."), text);
    assert.ok(!/:/.test(text), `no label-colon fragments: "${text}"`);
    assert.ok(!/(^|\. )Accountant\./.test(text), `no bare noun standing alone: "${text}"`);
  });

  test("a profession said as a sentence is kept as the sentence it is", () => {
    const text = buildPublic({ ...FRAGMENTS, profession: "I work as a product manager" });
    assert.ok(text.includes("I work as a product manager."), text);
  });
});

/* ------------------------------------------ the about-you re-voice (2026-12-03) --- */

/* The live complaint: the raw about-you answer, chip starters and all
   ("Weekdays, I usually…", "About a place: NA NA"), landed in the
   "How Ally sees you" summary as first person next to "You are…". The
   re-voice turns every chip starter into its "you" counterpart, drops
   chips answered with NA, and keeps the person's own words verbatim. */
const ABOUT_YOU_BLOB =
  "Weekdays, I usually go to office 8 am to 8 pm. Weekends, I like to go out for coffee. " +
  "But I also do household chores. A free evening for me is meeting friends. " +
  "Food: I'm intrested in Thai food and Indian food. Coffee or tea: I am a coffee perso. " +
  "With new people, I am generally not comfortable. What I'm hoping for here: " +
  "To help me settle in this new city. I speak Hindi and English. Single or married: I'm Single. " +
  "What I do: I'm a content writer. Work-wise, I am a content writer. I'm passionate about gardening. " +
  "Hobbies include painting. I moved here because of job transfer, What I strictly dislike: Fake people. " +
  "I'm a woman. Meeting people through Ally: I am open to meeting likeminded women " +
  "I'm originally from Patna. About a place: NA NA I'm staying in hsr layout black coffee.";

describe("the drink is said once, never twice", () => {
  test("the food line carries food, the drink line the drink (PM report 2026-12-03)", () => {
    /* Her report, verbatim: "Food-wise, you're north indian and coffee
       lover. And to drink, it's coffee." - the coffee was said twice,
       once as a food label and once as the drink. */
    const a = {
      name: "Meha", is_new: "Yes, I'm new here",
      food_veg: "North Indian | Coffee lover",
      food_drink: "Coffee",
    };
    const text = buildParagraphs(a as never).join(" ");
    assert.ok(text.includes("Food-wise, you're north indian."), text);
    assert.ok(text.includes("And to drink, it's coffee."), text);
    assert.ok(!/coffee lover/i.test(text), "the drink label is not repeated in the food line");
  });

  test("the drink picked on the eating question still gets its line", () => {
    const a = {
      name: "Meha", is_new: "Yes, I'm new here",
      food_veg: "North Indian | Coffee lover",
      /* no food_drink: the label is all Ally has, and it is enough. */
    };
    const text = buildParagraphs(a as never).join(" ");
    assert.ok(text.includes("And to drink, it's coffee lover."), text);
  });

  /* PM rule 2026-12-04 ("In what others see 'I eat south indian and
     thai. ' is written. Neither profile nor how others see captures all
     the food preferences. PLS FIX IT"): the old slice(0, 2) capped the
     public eating line at two options and silently dropped the rest. */
  test("the public summary names two, and SAYS there are more", () => {
    /* SUPERSEDED 2026-12-14: "IN SUMMARY WE DON'T NEED TO SHOW LIST OF
       ALL FAVORITE FOOD/ DRINK ITEMS. Just 2 food ueams is sufficient."
       Ten dishes read as an inventory in the text other people see.

       The 2026-12-04 rule this replaces was about a SILENT cut - the
       old slice(0, 2) dropped the rest with nothing to show for it, so
       two of ten read as the whole list. "and more besides" is what
       settles the two instructions: shorter, and still not a claim
       that this is everything. The PROFILE still names every one. */
    const a = {
      name: "Meha", is_new: "Yes, I'm new here",
      food_veg: "South Indian | North Indian | Thai | Continental",
    };
    const pub = buildPublic(a as never);
    assert.ok(pub.endsWith("I eat south indian and north indian, and more besides."), pub);
  });

  test("the public summary's eating line carries no drink either", () => {
    const a = {
      name: "Meha", is_new: "Yes, I'm new here",
      food_veg: "North Indian | Coffee lover",
      food_drink: "Coffee",
    };
    const pub = buildPublic(a as never);
    assert.ok(!/coffee/i.test(pub), pub);
  });
});

describe("the about-you answer is re-voiced, never pasted raw", () => {
  test("every chip starter becomes its you-counterpart", () => {
    const out = revoiceAboutYou(ABOUT_YOU_BLOB);
    assert.ok(out.includes("On weekdays, you usually go to office"), out);
    assert.ok(out.includes("On weekends, you like to go out for coffee"), out);
    assert.ok(out.includes("A free evening for you is meeting friends"), out);
    assert.ok(out.includes("To drink, you are a coffee perso"), out); /* her own words, typo kept */
    assert.ok(out.includes("With new people, you are generally not comfortable"), out);
    assert.ok(out.includes("What you're hoping for here is to help you settle in this new city"), out);
    assert.ok(out.includes("You're a content writer"), out);
    assert.ok(out.includes("Work-wise, you are a content writer"), out);
    assert.ok(out.includes("You're a woman"), out);
    assert.ok(out.includes("You're originally from Patna"), out);
    assert.ok(out.includes("You're staying in hsr layout black coffee"), out);
  });

  test("no first person survives, and dead chips (NA) never show", () => {
    const out = revoiceAboutYou(ABOUT_YOU_BLOB);
    assert.ok(!/\bi\b|\bI'm\b|\bmy\b|\bme\b/i.test(out), `no I/my/me left: "${out}"`);
    assert.ok(!out.includes("About a place"), out);
    assert.ok(!out.includes("NA"), out);
    assert.equal(revoiceAboutYou("About a place: NA NA"), "");
  });

  test("the food chip opens with a love, not an identity (PM request 2026-12-03)", () => {
    assert.equal(revoiceAboutYou("Food: I love non-veg and Thai food."), "Food-wise, you love non-veg and Thai food.");
    /* The old starter still re-voices text stored before the change. */
    assert.equal(revoiceAboutYou("Food: I'm a vegetarian."), "Food-wise, you're a vegetarian.");
  });

  test("the drink chip opens with the person in it (PM request 2026-12-03)", () => {
    assert.equal(
      revoiceAboutYou("Coffee or tea: I am a coffee perso."),
      "To drink, you are a coffee perso.", /* her own words, typo kept */
    );
    /* The old starter still re-voices text stored before the change. */
    assert.equal(revoiceAboutYou("Coffee or tea: filter coffee, no sugar."), "To drink, filter coffee, no sugar.");
  });

  test("the passion chip prompts hobbies too, not only passion (PM request 2026-12-03)", () => {
    assert.equal(
      revoiceAboutYou("My hobbies and passions: gardening and painting."),
      "Your hobbies and passions: gardening and painting.",
    );
    /* The old starter still re-voices text stored before the change. */
    assert.equal(revoiceAboutYou("I'm passionate about gardening."), "You're passionate about gardening.");
  });

  test("every chip on the about-you screen has a you-opener (parity)", () => {
    for (const chip of ABOUT_YOU_CHIPS) {
      const out = revoiceAboutYou(`${chip.seed}something honest`);
      assert.ok(!/\bi\b|\bI'm\b|\bmy\b|\bme\b/i.test(out), `chip "${chip.seed}" leaked first person: "${out}"`);
      /* "Work-wise, " legitimately keeps its prefix; what must never
         survive is the first person itself. */
    }
  });

  test("a fact said in the about-you answer is not repeated by the field line", () => {
    const paragraphs = buildParagraphs({ ...FRAGMENTS, about_you: ABOUT_YOU_BLOB, passion: "gardening" });
    const text = paragraphs.join("\n\n");
    const count = (text.match(/passionate about gardening/g) || []).length;
    assert.equal(count, 1, `said once, not duplicated: "${text}"`);
  });

  test("a multi-clause passion is not re-quoted clause by clause", () => {
    const paragraphs = buildParagraphs({
      ...FRAGMENTS, about_you: ABOUT_YOU_BLOB, passion: "gardening and painting",
    });
    const text = paragraphs.join("\n\n");
    /* The blob already says both, so the field line stays out entirely. */
    const count = (text.match(/passionate about/g) || []).length;
    assert.equal(count, 1, `said once, not duplicated: "${text}"`);
    assert.ok(!text.includes("gardening and painting"), text);
  });

  test("a clause the blob never said still earns its line", () => {
    const paragraphs = buildParagraphs({ ...FRAGMENTS, passion: "gardening and painting" });
    const text = paragraphs.join("\n\n");
    assert.ok(text.includes("You're passionate about gardening and painting."), text);
  });
});

/* ------------------------------------ the public summary (2026-12-03, second pass) --- */

describe("the public summary reads the chip-seeded answer, not the blob", () => {
  test("the time-off like comes from the seeded fragment, never a chip starter word", () => {
    const text = buildPublic({
      name: "Meha",
      is_new: "Yes, I'm new here",
      home_area: "HSR Layout",
      about_you: ABOUT_YOU_BLOB,
    });
    assert.ok(text.includes("On my time off, I like to go out for coffee."), text);
    assert.ok(!text.includes("like weekdays"), text);
  });

  test("old chip values sit mid-sentence, lower-cased", () => {
    const text = buildPublic({
      name: "Meha",
      is_new: "Yes, I'm new here",
      about_you: ABOUT_YOU_BLOB,
      looking_for: "Meeting people | A quiet café",
    });
    assert.ok(text.includes("Right now, I'm looking for meeting people and a quiet café."), text);
  });

  test("the four themes collapse to what the person means", () => {
    const text = buildPublic({
      name: "Meha",
      is_new: "Yes, I'm new here",
      about_you: ABOUT_YOU_BLOB,
      looking_for: "Help me know the places nearby | Help me find company for errands",
    });
    assert.ok(text.includes("Right now, I'm looking for the places nearby and company for errands."), text);
    assert.ok(!text.includes("Help me"), text);
    const priv = buildParagraphs({
      name: "Meha",
      is_new: "Yes, I'm new here",
      about_you: ABOUT_YOU_BLOB,
      looking_for: "Help me know what's happening around",
    }).join(" ");
    assert.ok(priv.includes("Right now, you're looking for what's happening around."), priv);
  });
});

/* The planning-a-move answer (PM request 2026-12-03): "Not arrived yet" must
   become prose that says the person is still on the way, never "you arrived
   not arrived yet". */
describe("someone who has not arrived yet", () => {
  /* The city is NAMED in this fixture since 2026-12-13. It used to be
     absent, and these tests passed only because the profile filled the
     gap with "Bengaluru" - so they were asserting a fabricated fact
     about someone's own move. The question is mandatory now; an answer
     set without it is one Ally failed to collect, and the test below
     covers what that must look like. */
  const a: Record<string, string> = { name: "Meha", city: "Bengaluru", is_new: "Yes, I'm new here", moved_from: "Pune, Maharashtra", arrived_on: NOT_ARRIVED_YET };

  test("the private summary says they are moving, not that they arrived", () => {
    const para = buildParagraphs(a as never).join(" ");
    assert.match(para, /You are moving to Bengaluru from Pune, Maharashtra\./);
    assert.match(para, /You haven't arrived yet/);
    assert.ok(!/arrived not arrived/.test(para), "the raw option is never pasted into a sentence");
  });

  test("the company line is in the future tense too (PM report 2026-12-03)", () => {
    /* "You moved here with friends" was a false past for someone whose
       flight is next week. */
    const para = buildParagraphs({ ...a, moved_with: "With friends" } as never).join(" ");
    assert.match(para, /You're moving here with friends\./);
    assert.ok(!/You moved here with friends/.test(para), "never the false past");
    /* Once they pick an arrival, the past tense returns. */
    const landed = buildParagraphs({ ...a, arrived_on: "This week", moved_with: "With friends" } as never).join(" ");
    assert.match(landed, /You moved here with friends\./);
  });

  test("the public summary still introduces them as new to their city", () => {
    const pub = buildPublic(a as never);
    assert.match(pub, /new to Bengaluru/);
  });

  test("with NO city named, no city is invented - in either summary", () => {
    /* PM 2026-12-13: "REMOVE ALL DEFAULTS TO Bengaluru". The private
       summary is the screen a person is asked to check and approve; the
       public one is what strangers read. Neither may name a place they
       never gave. */
    const nameless: Record<string, string> = { ...a };
    delete nameless.city;
    const para = buildParagraphs(nameless as never).join(" ");
    const pub = buildPublic(nameless as never);
    assert.ok(!/Bengaluru/.test(para), `private summary invented a city: ${para}`);
    assert.ok(!/Bengaluru/.test(pub), `public summary invented a city: ${pub}`);
    assert.match(para, /your new city/, "it says what it does not know");
    assert.match(pub, /a new city/);
  });
});

describe("the guided (numbered) about-you blob never reaches the profile raw", () => {
  /* The exact shape reported 2026-12-15: numbered starter lines with
     "..." separators, duplicated the structured fields (languages, food,
     weekdays...). The profile must be one natural sentence per row. */
  const GUIDED: Record<string, string> = {
    name: "billu rani", is_new: "Yes, I'm new here", city: "Pune",
    moved_from: "Delhi, Delhi", arrived_on: NOT_ARRIVED_YET,
    moved_reason: "I moved for my spouse's job", moved_with: "With family",
    stay_length: "Long term", has_place: "Yes",
    languages: "Hindi | Gujarati | Tamil | Punjabi",
    marital_status: "Married", occupation: "Homemaker",
    native_place: "Barpeta, Assam", passion: "cooking",
    food_veg: "North Indian | South Indian | Continental",
    food_drink: "matcha green tea person",
    weekdays: "..I do household work, grocery shopping",
    weekends: "go out with my family, I teach my daughter",
    free_time: "I generally go through my daughter's homework",
    hopes: "lots of friends",
    meeting_people: "Quiet and thoughtful - I need my own space, small groups, real conversations",
    absolute_nos: "traffic, pollution",
    spend_max: "444", open_to_meet: "Yes, preferably women",
    checkin_ok: "Yes, that's fine",
    about_you: [
      "1. I moved or will move to Pune because ...my husband got a job here.",
      "2. Coming with me (the people accompanying me) are ...my husband, my daughter, our dog",
      "3. I'm originally from (my native place) ...Kolkata",
      "4. What I like most about my native place and Delhi is ...the variety of food there",
      "5. For work, I (professional, student, homemaker) ...I am not working",
      "6. I speak (languages) ...Magahi, hindi, english, Bhojpuri, punjabi and Bengali",
      "7. I'm (single or married) ...married",
      "8. On weekdays I normally ...I do household work, grocery shopping",
      "9. On weekends I like to ...go out with my family",
      "10. A free evening for me is ...I go through my daughter's homework",
      "11. When it comes to food, I love ...Hakka noodles, manchurian, thai",
      "12. To drink, I'm more of a ...matcha green tea person",
      "13. In my free time I'm into ...meditation, sketching",
      "14. What I really don't like is ...traffic, pollution",
      "15. Personality wise, I am ...a friendly person but an introvert too.",
      "16. I'd be happy to meet (new people for company, like shopping or advice) ...yes, someone who knows the city well",
      "17. What I'm hoping for from Ally is ...help me settle down quickly",
    ].join("\n"),
  };

  test("no numbered starter lines, no ellipsis remnants, no first person", () => {
    const text = buildParagraphs(GUIDED as never).join("\n");
    const lines = text.split("\n").filter(Boolean);
    assert.ok(!lines.some((l) => /^\d+\./.test(l)), `numbered line survived: ${text}`);
    assert.ok(!text.includes("..."), `ellipsis survived: ${text}`);
    assert.ok(!/\b(I|I'm|my|me)\b/.test(text), `first person survived: ${text}`);
    assert.ok(lines.every((l) => /[.!?]$/.test(l)), "every row is a complete sentence");
  });

  test("a fact the structured fields already state is said exactly once", () => {
    const text = buildParagraphs(GUIDED as never).join("\n");
    assert.equal((text.match(/speak/gi) ?? []).length, 1, "languages once, not blob + field");
    assert.equal((text.match(/homemaker/gi) ?? []).length, 1);
    assert.equal((text.match(/married/gi) ?? []).length, 1);
    assert.equal((text.match(/household work/gi) ?? []).length, 1, "weekdays once, not blob + field");
    assert.equal((text.match(/Hakka noodles/gi) ?? []).length, 0, "the blob's dish list does not repeat the field's diet line");
    assert.ok(/Food-wise, you're north indian, south indian and continental\./.test(text), "the diet line is there once");
  });

  test("what only the blob says still survives, as a sentence", () => {
    const text = buildParagraphs(GUIDED as never).join("\n");
    assert.ok(/like most about your native place is the variety of food there/.test(text), text);
  });

  test("revoiceAboutYou alone cleans the numbered format too", () => {
    const out = revoiceAboutYou(GUIDED.about_you);
    assert.ok(!/^\d+\./m.test(out), "no numbering left");
    assert.ok(!out.includes("..."), "no dots left");
    assert.ok(!/\b(I|I'm|my|me)\b/.test(out), `no first person left: ${out}`);
  });
});

describe("PM 2026-12-23: blob-only answers still reach the profile", () => {
  const ASHOK: Record<string, string> = {
    name: "Ashok", is_new: "Yes, I'm new here", city: "Bengaluru",
    moved_from: "Batala, Punjab", arrived_on: "Not arrived yet",
    moved_reason: "I got admission in a college here", moved_with: "just me",
    occupation: "Student", has_place: "No",
    about_you: [
      "1. I moved or will move to Bengaluru because ...I got admission in a college here",
      "3. What I like most about Bodh Gaya and Batala is ...the warmth of the people",
      "4. For work, I (professional, student, homemaker) ...student currently but I was a professional earlier",
      "5. I speak (languages) ...Chinese, Oriya, Latin, Hindi, Maghi etc",
      "6. I'm (single, in a relationship, engaged or married) ...In relationship as of now",
      "7. On weekdays I normally ...spend time with my mom and dad and my pet Leo",
    ].join("\n"),
  };

  test("languages, relationship status and weekdays from the blob land in the profile", () => {
    const text = buildParagraphs(ASHOK as never).join("\n");
    assert.match(text, /You speak Chinese, Oriya, Latin, Hindi, Maghi/i, text);
    assert.match(text, /relationship/i, text);
    assert.match(text, /weekday.*mom and dad/i, text);
  });

  test("native place is recovered from the likes line, and past work survives", () => {
    const text = buildParagraphs(ASHOK as never).join("\n");
    assert.match(text, /native place is Bodh Gaya/i, text);
    assert.match(text, /professional earlier/i, "the occupation nuance must not be swallowed by the chip");
  });

  test("backfillFromBlob fills empty fields without overwriting answered ones", () => {
    const out = backfillFromBlob({ occupation: "Student", about_you: ASHOK.about_you });
    assert.equal(out.occupation, "Student");
    assert.match(out.languages, /Chinese/i);
    assert.match(out.marital_status, /relationship/i);
    assert.match(out.native_place, /Bodh Gaya/i);
  });
});
