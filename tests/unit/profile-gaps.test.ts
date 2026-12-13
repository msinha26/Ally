/* PM 2026-12-13, two reports about the profile screen.

   THE SUMMARY SAID SOMETHING SHE NEVER SAID. She wrote: "When it comes to
   food, I love ... Sattu puri, chole bhature, biryani, etc." Her profile
   came back "You eat Chicken and fish, no red meat and North Indian",
   and told her twice. Sattu puri and chole bhature are vegetarian and
   biryani is made both ways: the review had read DISHES as a DIET.
   Everything else on that screen was right, which is what made it worth
   tracing rather than rewriting.

   AND IT DID NOT SAY WHAT IT DID NOT KNOW: "LIST DOWN THE QUESTIONS HERE
   WHICH ARE NOT ANSWERED BY USER IN 'TELL ME ABOUT YOURSELF'. E.G. -->
   HAVE YOU MOVED IN ETC." */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unansweredQuestions, EATING_PREFERENCES } from "../../src/frontend/lib/onboarding.ts";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const LIVE = readFileSync(join(F, "lib/prompts", CLARIFYER_PROMPT), "utf8").replace(/\s+/g, " ");
const REVIEW = readFileSync(join(F, "app/onboarding/review/ReviewForm.tsx"), "utf8");

/** Her answers, as given in the 2026-12-13 session. */
const HERS = {
  name: "piku", city: "Mamit", moved_reason: "transfer", moved_with: "my kids and husband",
  native_place: "Gaya, Bihar", occupation: "Homemaker",
  languages: "Hindi | Punjabi | Bengali | English", marital_status: "Married",
  weekends: "go to movie", free_time: "a time to meet frends",
  food_veg: "Sattu puri, chole bhature, biryani",
  food_drink: "cold coffee, black coffee and chocolate milk",
  passion: "painting, learning new dishes to cook", absolute_nos: "people who gossip",
  meeting_people: "an extrovert", open_to_meet: "Yes, preferably women",
  hopes: "to settle in the new city soon", gender: "Woman",
} as never;

describe("a dish is not a diet", () => {
  test("the four diet chips are the ones that may not be guessed", () => {
    for (const chip of ["Veg only", "Eggitarian", "Chicken and fish, no red meat",
                        "Non-veg, red meat too"])
      assert.ok(EATING_PREFERENCES.includes(chip), `${chip} must still be a real chip`);
  });

  test("the live prompt forbids reading a dish as a diet", () => {
    assert.ok(LIVE.includes("A DISH IS NOT A DIET"));
    assert.ok(LIVE.includes("Naming food they like is not saying what they will eat"));
  });

  test("the reported case is quoted, so the rule is not abstract", () => {
    assert.ok(LIVE.includes("Sattu puri, chole bhature, biryani"));
    assert.ok(LIVE.includes("sattu puri and chole bhature are vegetarian"));
  });

  test("and a cuisine chip is held to the same bar", () => {
    assert.ok(LIVE.includes("pick it only if she names the cuisine"),
      "recognising the dishes as North Indian is not her saying it");
  });

  test("her words are what should be kept instead", () => {
    assert.ok(LIVE.includes("keep the dishes as HER WORDS"),
      "the field takes typed values, so nothing is lost by not guessing");
  });
});

describe("the profile says what Ally still does not know", () => {
  test("her session's gaps are listed, including the PM's own example", () => {
    const keys = unansweredQuestions(HERS).map((g) => g.key);
    assert.ok(keys.includes("has_place"), "\"have you moved in\" - the PM's example");
    assert.ok(keys.includes("is_new"));
    assert.ok(keys.includes("weekdays"), "asked on screen, never answered in her own words");
  });

  test("what she DID answer is never listed as a gap", () => {
    const keys = unansweredQuestions(HERS).map((g) => g.key);
    for (const answered of ["moved_reason", "native_place", "occupation", "languages",
                            "marital_status", "food_veg", "passion", "gender"])
      assert.ok(!keys.includes(answered), `${answered} was answered and must not be listed`);
  });

  test("Tell Me About Yourself is not listed against itself", () => {
    assert.ok(!unansweredQuestions(HERS).map((g) => g.key).includes("about_you"));
  });

  test("only questions that apply to her", () => {
    /* Someone who did not move for work is never shown the office
       question as a gap. */
    const notWorking = unansweredQuestions({ moved_reason: "homemaker" } as never).map((g) => g.key);
    assert.ok(!notWorking.includes("anchor_address"));
  });

  test("every gap carries the wording the screen will actually use", () => {
    for (const g of unansweredQuestions(HERS))
      assert.ok(g.prompt.trim().length > 0, `${g.key} listed with no question text`);
  });

  test("the review screen renders them, and says nothing when there are none", () => {
    assert.ok(REVIEW.includes("unansweredQuestions"));
    assert.ok(REVIEW.includes("Ally still doesn&apos;t know"));
    assert.ok(REVIEW.includes("if (gaps.length === 0) return null;"),
      "a finished profile must not show an empty box");
  });
});
