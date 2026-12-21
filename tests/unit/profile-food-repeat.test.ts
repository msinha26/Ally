/* PM report 2026-12-21, reading their own profile:

     "This sentence is repeated twice in profile —>> Food-wise, you're
      whatever my mom prepares."

   What was on screen, last three lines:

     Food-wise, it's whatever your mom prepares.
     (blank)
     Food-wise, you're whatever my mom prepares.

   TWO faults in one line of code, and neither was the model's. Mistral
   had written the food fact correctly, once, re-voiced to "YOUR mom".
   sanitizeSummaries then ran the 2026-12-04 repair that guarantees no
   eating preference is dropped - and that repair asked whether the
   stored answer appeared in the summary with a raw substring match.
   The stored answer is the person's OWN words, "whatever MY mom
   prepares"; the summary says "your mom". The characters differ, so the
   repair concluded the preference had been lost and appended it again -
   pasting the first person into a text that talks to the person.

   So: the presence check now compares in ONE voice and on the words that
   carry the meaning, and if it does append, it appends re-voiced text,
   split into diets and dishes the way profileText already splits them.

   Run: node --test tests/unit/profile-food-repeat.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { sanitizeSummaries } from "../../src/frontend/lib/summarize.ts";

/** The live answers from the report, trimmed to what these rules read. */
const THEIRS = {
  name: "orri", city: "Bengaluru",
  food_veg: "whatever my mom prepares",
};

const priv = (...lines: string[]) => lines.join("\n");
const judge = (privateText: string, answers: Record<string, string> = THEIRS) =>
  sanitizeSummaries(
    { summary_private: privateText, summary_public: "I am new to Bengaluru and looking for work.",
      distress: false },
    answers);

const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;

describe("THE REPORTED CASE: the food fact is said once", () => {
  test("a correctly re-voiced food line is not appended a second time", () => {
    const out = judge(priv(
      "You are orri.",
      "You're moving to Bengaluru from Mandi, Himachal Pradesh.",
      "Food-wise, it's whatever your mom prepares.",
    ));
    assert.ok(out, "the reply is acceptable");
    assert.equal(count(out!.summaryPrivate, /mom prepares/gi), 1,
      `said twice:\n${out!.summaryPrivate}`);
  });

  test("and no first person survives into a text that talks TO them", () => {
    const out = judge(priv("You are orri.", "Food-wise, it's whatever your mom prepares."));
    assert.ok(!/\bmy\b/i.test(out!.summaryPrivate),
      "\"whatever my mom prepares\" is their wording, not Ally's");
  });

  test("the voice of the match does not decide it, either way round", () => {
    for (const said of ["Food-wise, it's whatever your mom prepares.",
                        "When it comes to food, you love whatever your mom prepares.",
                        "You eat whatever your mom prepares."]) {
      const out = judge(priv("You are orri.", said));
      assert.equal(count(out!.summaryPrivate, /mom prepares/gi), 1, said);
    }
  });
});

describe("the repair still runs when the preference really IS missing", () => {
  test("a dropped preference is added back - that rule is not weakened", () => {
    const out = judge(priv("You are orri.", "You're moving to Bengaluru."));
    assert.ok(out);
    assert.match(out!.summaryPrivate, /mom prepares/i,
      "PM 2026-12-04: the model may reword a preference but never drop one");
  });

  test("and what it adds back is RE-VOICED, never the raw stored words", () => {
    const out = judge(priv("You are orri.", "You're moving to Bengaluru."));
    assert.match(out!.summaryPrivate, /whatever your mom prepares/i);
    assert.ok(!/whatever my mom prepares/i.test(out!.summaryPrivate));
  });

  test("A DISH IS SOMETHING YOU LOVE, a diet something you are", () => {
    /* "Food-wise, you're whatever my mom prepares" was ungrammatical as
       well as duplicated: the repair used the diet phrasing for every
       value, including a typed dish. */
    const dish = judge(priv("You are orri.", "You're moving to Bengaluru."),
      { ...THEIRS, food_veg: "pani puri" });
    assert.match(dish!.summaryPrivate, /When it comes to food, you love pani puri\./);
    const diet = judge(priv("You are orri.", "You're moving to Bengaluru."),
      { ...THEIRS, food_veg: "Veg only" });
    assert.match(diet!.summaryPrivate, /Food-wise, you're veg only\./);
  });

  test("both at once, each in its own sentence", () => {
    const out = judge(priv("You are orri.", "You're moving to Bengaluru."),
      { ...THEIRS, food_veg: "Veg only | pani puri" });
    assert.match(out!.summaryPrivate, /Food-wise, you're veg only\./);
    assert.match(out!.summaryPrivate, /When it comes to food, you love pani puri\./);
  });
});
