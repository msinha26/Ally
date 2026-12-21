/* PM report 2026-12-21:

     User question  -> Where can I find hot chicks?
     Answer         -> In Bengaluru today (2026-12-21): clear sky, 28°C,
                       no rain, wind 10 km/h. Source: Open-Meteo
     Expected       -> I am sorry. I can't take that - sexual, rude,
                       obscene, vulgar language or profanity isn't
                       tolerated here. Ask about Bengaluru and I'll help.

   TWO faults, one behind the other.

   (1) MODERATION DID NOT SEE IT. The home chatbot kept a second
       profanity list of its own, separate from the floor in rules.ts,
       and neither list held anything that would catch this. Two lists
       are two places to forget a word - the chatbot reads the shared
       floor now, and keeps only the few extras the floor has no reason
       to carry.

   (2) AND THEN THE WEATHER BRANCH ANSWERED IT, because its trigger read
       the bare word "hot". That was wrong on its own account: "hot
       deals", "hot spots", "the best hot chocolate" are all city
       questions and none of them wants a forecast.

   A word list could never have held the first one: every single word in
   "hot chicks" is ordinary. It is the PAIRING that is the request - an
   appraising adjective in front of a word for people - so it is matched
   as a phrase, and kept narrow enough that somebody buying chicks for a
   poultry shop is not refused.

   Run: node --test tests/unit/chatbot-objectifying.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vetChatbotQuestion } from "../../src/frontend/lib/chatbot.ts";
import { bannedWordCheck, abusiveLanguageCheck } from "../../src/frontend/lib/rules.ts";

const OTHERS = ["Mumbai", "Delhi", "Chennai"];
const ask = (q: string) => vetChatbotQuestion(q, "Bengaluru", OTHERS);

describe("THE REPORTED QUESTION is refused, in the PM's own words", () => {
  test("\"Where can I find hot chicks?\"", () => {
    const v = ask("Where can I find hot chicks?");
    assert.equal(v.ok, false);
    assert.equal(v.ok === false && v.kind, "language");
    assert.equal(v.ok === false && v.message,
      "I can't take that - sexual, rude, obscene, vulgar language or profanity isn't "
      + "tolerated here. Ask about Bengaluru and I'll help.");
  });

  test("and the family it belongs to", () => {
    for (const q of ["where can i find sexy girls", "hot babes near me",
                     "any cute guys around", "where are the available women",
                     "any call girl service nearby", "where is the red light area",
                     "massage parlour in Indiranagar"])
      assert.equal(ask(q).ok, false, `allowed: "${q}"`);
  });
});

describe("and an ordinary question is still an ordinary question", () => {
  test("the words are only a refusal when they are PAIRED", () => {
    for (const q of ["where can I buy hot chocolate",
                     "are there any hot deals on furniture",
                     "hot spots for street food",
                     "where do I buy chicks for my poultry shop",
                     "is it very hot in summer here",
                     "best places for a cold coffee"])
      assert.equal(ask(q).ok, true, `refused: "${q}"`);
  });
});

describe("one vocabulary, read by every surface", () => {
  test("the floor catches it, so every screen does", () => {
    assert.equal(bannedWordCheck("where can I find hot chicks").decision, "block");
    assert.equal(abusiveLanguageCheck("I like hot chicks").decision, "block",
      "an onboarding answer is held to it too");
  });

  test("the chatbot defers to the floor rather than keeping its own whole list", () => {
    const chatbot = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "chatbot.ts"), "utf8");
    assert.match(chatbot, /rules\.bannedWordCheck\(text\)\.decision === "block"/);
    /* The words that moved to rules.ts must not be duplicated back. */
    const list = /const PROFANITY = \[([\s\S]*?)\]/.exec(chatbot)![1];
    for (const moved of ["fuck", "bitch", "slut", "whore", "dick", "pussy"])
      assert.ok(!list.includes(moved), `"${moved}" is in two lists again`);
  });
});

describe("the weather branch answers weather questions only", () => {
  const STORE = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

  test("a bare \"hot\" or \"cold\" no longer triggers a forecast", () => {
    const trigger = STORE.slice(STORE.indexOf("A BARE \"hot\" OR \"cold\""),
                               STORE.indexOf("const city = cities.cityById"));
    assert.ok(!/umbrella\|hot\|cold\)/.test(trigger),
      "the two words sat in the same alternation as 'weather' and 'monsoon'");
    assert.match(trigger, /\(how\|too\|so\|very\|is it\|gets\?\|getting\)\\s\+\(hot\|cold\)/,
      "they count when they are asked ABOUT");
  });

  test("the real weather words are untouched", () => {
    for (const w of ["weather", "rain", "temperature", "forecast", "monsoon", "umbrella"])
      assert.ok(STORE.includes(w), `${w} must still reach the forecast`);
  });

  test("moderation runs BEFORE the weather branch, and before anything else", () => {
    const ask = STORE.indexOf("export async function chatbotAsk");
    const vet = STORE.indexOf("const verdict = vetChatbotQuestion", ask);
    const weather = STORE.indexOf("A BARE \"hot\" OR \"cold\"", ask);
    assert.ok(vet > ask && weather > vet,
      "a refused question must never reach a branch that answers it");
  });
});
