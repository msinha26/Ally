/* The three defects from the 2026-12-07 screenshots that the APP can
 * guarantee, rather than ask the model for.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { duplicatesWiredQuestion, validSkips } from "../../src/frontend/lib/clarify.ts";
import { QUESTIONS } from "../../src/frontend/lib/onboarding.ts";

const wired = QUESTIONS.map((q) => q.prompt);
const upcoming = QUESTIONS.map((q) => ({ key: q.key, prompt: q.prompt, mandatory: !!q.mandatory }));

describe("a follow-up may not be a wired question in a hat", () => {
  test("THE REPORT: the drink question shown to someone who already answered it", () => {
    /* The wired question was reworded on 2026-12-07 ("Coffee or tea, and
       how do you take it?" -> "What do you usually drink, and how do you
       take it?") because it contradicted an answer of "vegetable juice".
       The guard still catches a follow-up that restates it. */
    assert.equal(duplicatesWiredQuestion("What do you usually drink, and how do you take it?", wired), true);
    assert.equal(duplicatesWiredQuestion("What do you usually drink?", wired), true);
  });

  test("THE GUARD'S LIMIT, stated rather than papered over", () => {
    /* It compares WORDS. The originally reported string, "How do you take
       your coffee or tea, if at all?", is no longer caught - rewording the
       wired question moved the words out from under it, and nothing wired
       says "coffee" or "tea" any more. Its content words are {take,
       coffee, tea}, which share one word with the new question.

       That is a real narrowing and it is recorded here rather than hidden
       by editing the input until it passes. The primary defence was never
       this function: instruction 5 of the clarifier prompt forbids
       restating a wired question at all, and the app's check is the
       backstop for when the model ignores it. The backstop now covers
       rewordings that keep the vocabulary, not ones that change it. */
    assert.equal(duplicatesWiredQuestion("How do you take your coffee or tea, if at all?", wired), false);
  });

  test("a SHORTENED question counts, not just a reworded one", () => {
    /* Measured live: the model returned this, which is the languages
       question with "Pick all that fit." trimmed off. Jaccard scores it
       0.5; only containment catches it. */
    assert.equal(duplicatesWiredQuestion("Which languages do you speak?", wired), true);
  });

  test("the guard catches every wired question except two, and names them", () => {
    /* The guard needs TWO shared content words: discarding on one would
       throw away good follow-ups that merely share a common word (the
       one-way test below is exactly that case). So a question that
       reduces to a single content word cannot be caught.

       Exactly two do, and both are harmless: identity questions a
       follow-up must never ask anyway. The name is never sent to the
       model at all (privacy rule), and gender is a private attribute
       (constitution rule 3) that no follow-up may raise.

       If this list ever grows, the new entry needs that same argument
       made for it - which is why the test asserts the whole set. */
    const uncaught = wired.filter((q) => !duplicatesWiredQuestion(q, wired));
    assert.deepEqual(uncaught, ["What is your name?", "What is your gender?"]);
  });

  test("real follow-ups survive", () => {
    for (const ok of [
      "Got biryani. What else do you usually eat?",
      "Got chhat and dosa. What else do you usually eat?",
      "Whereabouts is that? An area name is plenty.",
      "I didn't quite catch that - what do you actually end up doing on a Saturday?",
      "Which areas are you considering?",
    ]) {
      assert.equal(duplicatesWiredQuestion(ok, wired), false, ok);
    }
  });

  test("containment is one-way: a long follow-up does not swallow a short question", () => {
    /* "What is your name?" has one content word. Without the two-shared
       floor and the one-way check, anything mentioning a name would go. */
    assert.equal(duplicatesWiredQuestion("Whereabouts is that? An area name is plenty.", wired), false);
  });
});

describe("skip_questions: the field name is not the question key", () => {
  test("THE REPORT: the model names profession, the app must skip occupation", () => {
    /* Measured live on a long answer: skip_questions came back
       [..., "profession", ...]. profession is a FIELD; occupation is the
       question. The unknown key was dropped and the occupation screen was
       shown to a woman who had just said she is a housewife. */
    assert.deepEqual(validSkips(["profession"], upcoming), ["occupation"]);
  });

  test("naming both does not skip it twice", () => {
    assert.deepEqual(validSkips(["profession", "occupation"], upcoming), ["occupation"]);
  });

  test("the alias does not smuggle past the other guards", () => {
    const mandatoryOnly = QUESTIONS
      .filter((q) => q.key === "occupation")
      .map((q) => ({ key: q.key, prompt: q.prompt, mandatory: true }));
    assert.deepEqual(validSkips(["profession"], mandatoryOnly), [],
      "a mandatory question is never skipped, however it is named");
    assert.deepEqual(validSkips(["profession"], []), [],
      "a question not coming up is never skipped");
  });

  test("the five LIST questions are still refused, however named", () => {
    assert.deepEqual(validSkips(["food_veg", "languages", "looking_for"], upcoming), []);
  });
});
