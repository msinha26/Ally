/* PM report 2026-12-21:

     "User said 'I am engaged'. Yet, the question asked to the user was
      -> Single or married? / Single / Married / Prefer not to say
      We can add more options such as committed and engaged too."

   From the live profile: his Tell Me About Yourself answer 6 read "I am
   engaged", and his stored answers read

     marital_status: Single
     marital_note:   engaged

   Three chips, and his answer was none of them, so the AI review rounded
   it to the nearest one. He was then asked a question he had already
   answered, and his profile told him he was single.

   It is the SECOND report of this shape. PM 2026-12-14: "User said she
   is single but committed. BUT summary says you are single." That one
   was answered by adding marital_note, a free-text field beside the
   chips - a patch over a vocabulary too small to hold the common
   answers. This is the vocabulary.

   Run: node --test tests/unit/marital-status-options.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ABOUT_YOU_CHIPS, aboutYouSeed, chipsOf, questionByKey } from "../../src/frontend/lib/onboarding.ts";
import { buildParagraphs } from "../../src/frontend/lib/profileText.ts";
import { sanitizeSummaries } from "../../src/frontend/lib/summarize.ts";

const at = (...p: string[]) => join(import.meta.dirname, "..", "..", ...p);

describe("the chips hold the answers people actually give", () => {
  test("THE REPORTED ANSWER IS A CHIP NOW", () => {
    assert.ok(questionByKey("marital_status")!.options!.includes("Engaged"));
  });

  test("and so is the one reported on 2026-12-14", () => {
    assert.ok(questionByKey("marital_status")!.options!.includes("In a relationship"),
      "\"single but committed\" had no chip either");
  });

  test("the five, in the order a life runs", () => {
    assert.deepEqual(questionByKey("marital_status")!.options,
      ["Single", "In a relationship", "Engaged", "Married", "Prefer not to say"]);
  });

  test("declining is still offered, and is still last", () => {
    const o = questionByKey("marital_status")!.options!;
    assert.equal(o[o.length - 1], "Prefer not to say");
  });

  test("a two-way question no longer heads a five-way screen", () => {
    assert.equal(questionByKey("marital_status")!.prompt, "What's your relationship status?");
  });
});

describe("the AI review can pin every one of them", () => {
  test("the clarify schema reads its enum from the catalogue, so it cannot drift", () => {
    const route = readFileSync(at("src", "frontend", "app", "api", "clarify", "route.ts"), "utf8");
    assert.match(route, /marital_status: \{[\s\S]{0,120}?enum: \[\.\.\.chipsOf\("marital_status"\), null\]/,
      "a chip added to the screen is extractable the same day");
    assert.deepEqual(chipsOf("marital_status"), questionByKey("marital_status")!.options);
  });

  test("the free-text note SURVIVES - a chip can be exact and still not the whole story", () => {
    const route = readFileSync(at("src", "frontend", "app", "api", "clarify", "route.ts"), "utf8");
    assert.match(route, /marital_note: \{/,
      "\"married, long distance\" is more than any chip says");
  });
});

describe("the starter asks in the same vocabulary the screen stores", () => {
  test("the bracket names all four, so a typed answer lands on a chip", () => {
    const seed = ABOUT_YOU_CHIPS.find((c) => c.key === "marital_status")!.seed;
    assert.equal(seed, "I'm (single, in a relationship, engaged or married) ");
    assert.equal(aboutYouSeed(seed, {} as never), "I'm (single, in a relationship, engaged or married) ");
  });

  test("and the profile can still re-voice a line typed against it", () => {
    const text = readFileSync(at("src", "frontend", "lib", "profileText.ts"), "utf8");
    assert.match(text, /single, in a relationship, engaged or married/,
      "the guided-seed frame must match the starter, or the line reaches the profile raw");
    assert.match(text, /single or married/,
      "and the OLD starter stays matched - it is in people's stored answers");
  });
});

describe("the profile says each status back, and never the declined one", () => {
  const say = (marital_status: string) =>
    buildParagraphs({ name: "orri", city: "Bengaluru", marital_status }).join("\n");

  test("every chip has its own sentence", () => {
    assert.match(say("Single"), /You're single\./);
    assert.match(say("In a relationship"), /You're in a relationship\./);
    assert.match(say("Engaged"), /You're engaged\./);
    assert.match(say("Married"), /You're married\./);
  });

  test("a person who declined is not described", () => {
    const out = say("Prefer not to say");
    assert.ok(!/prefer not to say/i.test(out), "the decline is not a status to read back");
    assert.ok(!/You're single|You're married|engaged|in a relationship/i.test(out));
  });
});

describe("the new statuses are private, exactly as the old two were", () => {
  test("the public summary may not carry any of them", () => {
    const summarize = readFileSync(at("src", "frontend", "lib", "summarize.ts"), "utf8");
    const forbidden = summarize.slice(summarize.indexOf("const PUBLIC_FORBIDDEN"),
                                      summarize.indexOf("const PUBLIC_FORBIDDEN") + 700);
    for (const word of ["married", "single", "engaged", "in a relationship"])
      assert.ok(forbidden.includes(word), `"${word}" must be refused in the public text too`);
  });

  test("and the guard is exercised, not merely present", () => {

    for (const leak of ["I am engaged and new to Bengaluru.",
                        "I'm in a relationship and new to Bengaluru."]) {
      const out = sanitizeSummaries(
        { summary_private: "You are orri.\nYou're moving to Bengaluru.",
          summary_public: leak, distress: false },
        { name: "orri", city: "Bengaluru", marital_status: "Engaged" });
      assert.equal(out, null, `the public text leaked a status: "${leak}"`);
    }
  });
});
