/* PM report 2026-12-21, reading their own profile:

     "Review user's answers and tell why art places and yoga and
      meditation spots were added in profile
      You like places like coffee shops, art spaces and yoga or
      meditation spots."

   Their stored interest_places read `coffee_tea | art | yoga_meditation`.
   Against their sixteen Tell Me About Yourself answers:

     coffee_tea      "I go to some cafe nearby", "more of a green tea
                     person"                                    GROUNDED
     art             "sometimes sketching, some painting"       GROUNDED
     yoga_meditation nothing. The word yoga does not appear in their
                     answers and neither does meditation.

   What it was read from was answer 14, PERSONALITY WISE: "an easy going
   person who is spiritual and God fearing" - because the clarify
   schema's own description listed 'spiritual' as a trigger for
   yoga_meditation, in as many words.

   It costs twice: the tags are read back to the person as things they
   said they like, AND they decide which kinds of place Ally fetches, so
   a disposition read as an activity sends the curation after yoga
   studios as well.

   Run: node --test tests/unit/interest-tags-grounded.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROUTE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "clarify", "route.ts"), "utf8");
const PROMPT = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts",
       "onboarding-clarifier.v62.md"), "utf8");

/* The schema description, which is what the model is actually told. */
const DESC = ROUTE.slice(ROUTE.indexOf("interest_places: {"),
                         ROUTE.indexOf("household_needs: {"))
  /* Our own explanatory comments quote the defect; they are not instructions. */
  .replace(/\/\*[\s\S]*?\*\//g, "");

describe("a disposition is not an activity", () => {
  test("THE ROOT CAUSE: 'spiritual' no longer triggers yoga_meditation on its own", () => {
    assert.ok(!/yoga_meditation[^;]*'spiritual'/.test(DESC),
      "the schema used to list 'spiritual' as a trigger, so the model obliged");
  });

  test("the tag asks for the PRACTICE instead", () => {
    assert.match(DESC, /'yoga_meditation' they PRACTISE yoga or meditate/,
      "something they do, not something they are");
  });

  test("and the rule is stated outright, with the words it covers", () => {
    assert.match(DESC, /WHO SOMEONE IS IS NOT SOMEWHERE THEY GO/);
    for (const word of ["spiritual", "God fearing", "easy going"])
      assert.ok(DESC.includes(word), `"${word}" is named as earning no tag`);
    assert.match(DESC, /Tag what they say they DO or GO TO/);
  });

  test("the prompt carries the same rule, and the reported answer as its example", () => {
    assert.match(PROMPT, /WHO SOMEONE IS IS NOT SOMEWHERE THEY GO/);
    assert.match(PROMPT, /"An easy going person who is spiritual and God fearing" is\s*\n?\s*\[\]/,
      "the exact answer from the report, and the empty tag list it earns");
  });

  test("the prompt's own example now says which half earned the tag", () => {
    assert.match(PROMPT, /earned by "I MEDITATE DAILY", not by "spiritual"/,
      "\"I am a spiritual person, I meditate daily\" is tagged for the meditating");
  });

  test("the cost of getting it wrong is written down where it is decided", () => {
    assert.match(PROMPT, /read back to the person as things they\s+said they like,\s+AND they decide which kinds of place Ally goes and fetches/,
      "a wrong tag is both a wrong sentence and a wrong recommendation");
  });
});

describe("what WAS grounded stays grounded - this is not a retreat from reading", () => {
  test("the tags their answers really did earn are still asked for", () => {
    assert.match(DESC, /'art' painting, sketching, drawing/);
    assert.match(DESC, /'coffee_tea' coffee, chai, green tea, matcha/);
  });

  test("and the closed list is unchanged - no tag was removed", () => {
    for (const tag of ["art", "crafts", "dance", "music", "films", "reading",
                       "yoga_meditation", "faith", "fitness", "swimming",
                       "outdoors", "sports", "coffee_tea", "cooking"])
      assert.ok(ROUTE.includes(`"${tag}"`), `${tag} is still offered`);
  });
});
