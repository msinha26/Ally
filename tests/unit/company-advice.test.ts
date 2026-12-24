/* PM report 2026-12-21, Find Company:

     Question -> "I'm looking for somebody to get advice on how to move
                  forward in my career. Somebody who is, you know,
                  working in a startup."
     Response -> "This question doesn't require company - Ally can
                  answer it in the Home chat..."
     Expected -> "User wanted to connect with someone who can advice him
                  on career. Ally should have allowed him to connect
                  with locals."

   THE WORDS THAT DID IT: "who is". It sits in NOT_COMPANY because a
   question OPENING with it is trivia ("who is the chief minister") -
   but here it is mid-sentence, a relative clause describing the PERSON
   he wanted to meet. "Somebody WHO IS working in a startup" is the
   opposite of a trivia question: it is the description of a human
   being, and no web search is that person.

   Two more gaps behind it. COMPANY_NEED held "someone to" and "someone
   who" and not "somebody" at all, so nothing matched on the way in. And
   ADVICE was in neither list - asking a person who has already done the
   thing is one of the commonest reasons a newcomer wants to meet
   anybody, and the screen had no word for it.

   The PM also set the policy for what advice may be ABOUT: "NON DANGER,
   NON SEXUAL, NON CRIMINAL, NON VULGAR, NON DRUG, NON PROFANITY, NON
   FRAUD, NON THEFT, NON PEDOPHILE, NON DANGEROUS AND LEGAL only", with
   the full eight-point list now in company-need.v3.md.

   Run: node --test tests/unit/company-advice.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vetCompanyQuestion } from "../../src/frontend/lib/rules.ts";

const PROMPT = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts",
       "company-need.v4.md"), "utf8");
const COMPOSE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts", "compose.ts"), "utf8");

describe("THE REPORTED QUESTION reaches the locals", () => {
  test("the question, verbatim", () => {
    assert.deepEqual(
      vetCompanyQuestion("I'm looking for somebody to get advice on how to move forward "
        + "in my career. Somebody who is, you know, working in a startup."),
      { ok: true });
  });

  test("\"who is\" mid-sentence describes a person, not a fact", () => {
    assert.equal(vetCompanyQuestion("someone who is doing their CA here").ok, true);
    assert.equal(vetCompanyQuestion("a neighbour who is from Kerala too").ok, true);
  });

  test("but a question that OPENS with it is still trivia", () => {
    for (const q of ["who is the chief minister of Karnataka",
                     "what is the weather tomorrow",
                     "tell me about Indiranagar",
                     "how do I do yoga"])
      assert.equal(vetCompanyQuestion(q).ok, false, `allowed: "${q}"`);
  });

  test("and a polite lead-in does not smuggle one past", () => {
    assert.equal(vetCompanyQuestion("hi, what is the metro fare to Whitefield").ok, false);
    assert.equal(vetCompanyQuestion("hey who is the best dentist").ok, false);
  });

  test("SOMEBODY is the same word as SOMEONE", () => {
    for (const q of ["looking for somebody to walk with", "somebody who runs in the morning",
                     "somebody for a badminton game"])
      assert.equal(vetCompanyQuestion(q).ok, true, q);
  });

  test("asking a person for ADVICE is a company need", () => {
    for (const q of ["looking for a mentor in product design",
                     "anyone who has rented here who can advise me on the agreement?",
                     "a parent here I can ask about school admissions",
                     "someone who has done the Bangalore to Mysore drive",
                     "anyone with experience with the RTO process"])
      assert.equal(vetCompanyQuestion(q).ok, true, `refused: "${q}"`);
  });
});

describe("the prompt says advice needs a person, and why", () => {
  test("it is the live prompt", () => {
    assert.match(COMPOSE, /COMPANY_NEED_PROMPT = "company-need\.v4\.md"/);
  });

  test("the reported case is in it as an example that passes", () => {
    assert.match(PROMPT, /somebody to get advice on how to move forward in my\s*\n?\s*career/);
    assert.match(PROMPT, /ASKING ANOTHER PERSON FOR ADVICE NEEDS ANOTHER PERSON/);
  });

  test("a relative clause is named as a description of a person", () => {
    assert.match(PROMPT, /is a description of a human being, never a trivia question/);
  });

  test("and the topics advice may cover are listed, so it is not guesswork", () => {
    for (const topic of ["careers", "studying", "learning", "paperwork", "parenting"])
      assert.ok(PROMPT.includes(topic), `${topic} is not named as allowed`);
  });
});

describe("the PM's eight blocks, in the prompt, each one of them", () => {
  const has = (re: RegExp, what: string) => assert.match(PROMPT, re, `missing: ${what}`);

  test("all eight headings", () => {
    has(/CHILD SAFETY, zero tolerance/, "child safety");
    has(/DANGER AND HARM/, "danger");
    has(/ILLEGAL AND CRIMINAL ACTIVITY/, "crime");
    has(/FRAUD AND THEFT/, "fraud");
    has(/DRUGS AND CONTROLLED SUBSTANCES/, "drugs");
    has(/SEXUAL AND ADULT CONTENT/, "sexual");
    has(/PROFANITY AND VULGARITY/, "profanity");
    has(/PERSONALLY IDENTIFIABLE INFORMATION, never accepted/, "PII");
  });

  test("the PII list names the kinds the PM named", () => {
    for (const kind of ["passport", "driving licence", "national ID", "tax",
                        "bank or card numbers", "passwords", "OTPs", "PINs",
                        "private API keys", "biometric"])
      assert.ok(PROMPT.includes(kind), `PII kind missing: ${kind}`);
  });

  test("intent is judged, not vocabulary - including coded language and jokes", () => {
    has(/Judge the UNDERLYING INTENT, including coded language, slang, euphemism/, "intent check");
    has(/hypothetical, fictional, educational or a joke/, "framings");
    has(/ambiguous and could cross into a restricted area, ask\s*\n?\s*for clarification/, "clarify");
  });

  test("high-stakes advice is a NOTE, never a refusal", () => {
    /* A newcomer asking which hospital people trust is asking something
       ordinary; the professional-advice line must not become a ninth
       block. */
    has(/That is a note to add, not a reason to refuse/, "the note");
  });

  test("a refusal is plain - no lecture, no repeating it back", () => {
    has(/Never explain, never lecture, never repeat the\s*\n?\s*question back/, "refusal style");
  });

  test("safety still outranks the company question", () => {
    has(/SAFETY IS DECIDED FIRST/, "ordering");
    has(/Never let a yes on question 2 carry a no on question 1/, "no exception");
  });

  test("and the refusing examples cover the new topics", () => {
    for (const re of [/fake experience letter/, /controlled substance/,
                      /my PAN is ABCDE1234F/, /12-year-old/])
      assert.match(PROMPT, re);
  });
});

describe("PM 2026-12-24: 'where can I find good movie directors?' is advice FROM a person - allowed", () => {
  test("the keyword layer already allows it (movie is a company keyword)", () => {
    assert.deepEqual(vetCompanyQuestion("Where can I find good movie directors?"), { ok: true });
  });
  test("the live prompt (v4) teaches the find-a-PERSON rule with this exact case", () => {
    const PROMPT = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts", "company-need.v4.md"), "utf8");
    assert.match(PROMPT, /where can I find good movie directors\?" -> \{"ok": true, "kind": "talk"\}/i,
      "the reported question is an explicit ok:true talk example");
    assert.match(PROMPT, /SEEKS A PERSON/, "the rule is stated, not just exemplified");
    assert.match(PROMPT, /where to find the best samosa\?" -> \{"ok": false/, "place/thing finds stay not-company");
  });
});
