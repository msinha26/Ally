/* PM report 2026-12-21, three questions the chatbot would not answer
   while a plain web search answered each of them in a line:

     Who is the infrastructure minister of Bangalore?
     Who is the richest person in Bangalore?
     Which areas are safe in Bengaluru?
       -> "I'm sorry, I don't have a reliable answer for that right now."

   Retrieval was never the problem. Measured: lib/webSearch.ts returns
   the right pages for all three, and lib/cityAnswer.ts turns them into
   correct, cited answers the moment it is handed the question. Nothing
   was handing it the question. THREE separate gates, each closing on a
   different one:

   (1) "WHO" WAS NOT A QUESTION WORD. routeRequest's fact branch listed
       where/how/what/which/when and not who, so a question about a
       PERSON fell through to "asks for somewhere to go" and ran the
       places pipeline, which has no cafe to return for a cabinet
       minister.

   (2) A JUDGEMENT QUESTION DEAD-ENDED. createRequest sends one straight
       to awaiting_consent (PRD 8.6: Ally never rates an area itself),
       which is right for the ask screen, where offering locals is the
       point. The chatbot offers no locals, so there it is a dead end.
       The PM's own interim rule settles what to do instead: "till the
       time we don't have enough people on the platform - the AI can
       fetch information from credible sources in the web about what
       people are saying ... and mention the source."

   (3) AND A CITY QUESTION NEEDS NO AREA. createRequest throws outright
       when none is chosen, because the places pipeline has nowhere to
       search; the chatbot turned that throw into the same sentence.

   Run: node --test tests/unit/chatbot-city-facts.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routeRequest } from "../../src/frontend/lib/store.ts";

const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
const ASK = STORE.slice(STORE.indexOf("export async function chatbotAsk"),
                        STORE.indexOf("function nowMinutesIst"));

describe("(1) a question about a PERSON is a fact question", () => {
  test("THE REPORTED TWO now route to the city answerer", () => {
    for (const q of ["Who is the infrastructure minister of Bangalore?",
                     "Who is the richest person in Bangalore?"]) {
      const r = routeRequest(q);
      assert.equal(r.label, "fact", `"${q}" routed to ${r.label}`);
      assert.equal(r.needsLocalJudgement, false);
    }
  });

  test("and the rest of the question words that were missing", () => {
    for (const q of ["Whose signature is needed on a rental agreement?",
                     "Why is traffic so bad on the ORR?",
                     "Whom do I contact for a water connection?"])
      assert.equal(routeRequest(q).label, "fact", q);
  });

  test("a question asking for somewhere to GO is still a places question", () => {
    for (const q of ["where can I find a good cafe", "a quiet place to work",
                     "best dosa near me"])
      assert.equal(routeRequest(q).label, "places", q);
  });

  test("and distress still outranks every one of them", () => {
    assert.equal(routeRequest("who can help me, I want to end my life").reason, "distress");
  });
});

describe("(2) when Ally may not judge, the sources still speak", () => {
  test("a judgement question asks the city answerer before giving up", () => {
    assert.match(ASK, /if \(!answered \|\| request\.needsLocalJudgement\) \{[\s\S]*?if \(await sourcedAnswer\(request\.id\)\) return;/);
  });

  test("the PM's interim rule is quoted where the decision is made", () => {
    assert.match(ASK, /till the time we don't\s*\n?\s*have enough people on the platform/);
  });

  test("Ally's own judgement is still withheld - the sources are QUOTED", () => {
    assert.match(ASK, /REPORTS rather than rates/);
  });

  test("the fallback is still there when the sources say nothing", () => {
    assert.match(ASK, /push\("ally", chatbotFallback, undefined, request\.id\);/);
  });
});

describe("(3) a city question needs no area", () => {
  test("the throw no longer becomes a shrug", () => {
    assert.match(ASK, /\} catch \{[\s\S]*?if \(await sourcedAnswer\(\)\) return;[\s\S]*?push\("ally", chatbotFallback\);/);
    assert.match(ASK, /A CITY QUESTION NEEDS NO AREA/);
  });

  test("one helper, used by both paths, so they cannot drift", () => {
    assert.match(ASK, /const sourcedAnswer = async \(requestId\?: string\): Promise<boolean>/);
    assert.equal((ASK.match(/await sourcedAnswer\(/g) ?? []).length, 2);
  });

  test("it carries the citations, which is the whole point of the rule", () => {
    assert.match(ASK, /push\("ally", sourced\.text, sourced\.sources, requestId, sourced\.whySuggested\);/);
  });

  test("and an empty answer is not an answer", () => {
    assert.match(ASK, /if \(!sourced \|\| !sourced\.text\.trim\(\)\) return false;/);
  });
});

describe("moderation is still the first gate, ahead of all of it", () => {
  test("nothing above vetChatbotQuestion can answer anything", () => {
    const vet = ASK.indexOf("const verdict = vetChatbotQuestion");
    assert.ok(vet > -1);
    assert.ok(ASK.indexOf("const sourcedAnswer") > vet,
      "the sourced path must sit below the refusal, not beside it");
    assert.ok(ASK.indexOf("A BARE \"hot\" OR \"cold\"") > vet);
  });
});
