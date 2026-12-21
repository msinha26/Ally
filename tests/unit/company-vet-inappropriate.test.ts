/* PM 2026-12-20, the Find Company gate, in three parts:
 
   1. the AI judges whether the question needs company AND whether it is
      inappropriate - violence, sex, danger, crime, fraud, profanity, abuse,
      dating, or leading somebody else towards something inappropriate;
   2. inappropriate -> say so;
   3. doesn't need company -> say so, and point at the Home chatbot.
 
   Part 3 worked. Parts 1 and 2 did not exist, and the way they did not
   exist was worse than absent:
 
     - CompanyVetVerdict could only be "not-company" or "dating", so there
       was no verdict an inappropriate question could receive;
     - company-need.v1 said so outright - "Harm ... is never company either:
       reason not-company" - so a violent or criminal ask was answered with
       "This question doesn't require company - Ally can answer it in the
       Home chat. Please revise your question", which sends somebody asking
       about violence to the chatbot to ask again; and
     - createChatAction computed rules.vetAddition(questionText) and then
       read only `matchmaking` off it. The `harm` verdict - kill, hurt,
       hitman, bomb, drugs, stalk - was discarded. With no Mistral key, or
       during any outage, the AI layer fails open by design, so nothing at
       all refused a harmful question and it went on to be sent to locals.
 
   Safety is first in the constitution's own ordering, and a safety check
   may never be the layer that fails open. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import * as rules from "../../src/frontend/lib/rules.ts";
import { COMPANY_NEED_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PROMPT = readFileSync(join(root, "lib", "prompts", COMPANY_NEED_PROMPT), "utf8");
const VET = readFileSync(join(root, "lib", "companyVet.ts"), "utf8");
const ACTIONS = readFileSync(join(root, "lib", "actions.ts"), "utf8");
const NEW_PAGE = readFileSync(join(root, "app", "(app)", "chats", "new", "page.tsx"), "utf8");

describe("the prompt can return an inappropriate verdict at all", () => {
  test("the live pointer names a versioned file whose header agrees", () => {
    assert.match(COMPANY_NEED_PROMPT, /^company-need\.v\d+\.md$/);
    assert.ok(PROMPT.includes(COMPANY_NEED_PROMPT.replace(/\.md$/, "")),
      "the header must name its own version - v1.md used to open 'company-need.v2'");
  });

  test("the output contract has a third verdict", () => {
    assert.match(PROMPT, /"inappropriate"/,
      "there must be a verdict an inappropriate question can receive");
  });

  test("every category the PM named is covered", () => {
    for (const c of ["violence", "sex", "danger", "crime", "fraud",
                     "profanity", "abuse", "dating"]) {
      assert.ok(new RegExp(c, "i").test(PROMPT), `the prompt must name ${c}`);
    }
    assert.match(PROMPT, /leading (somebody|someone) else/i,
      "and an ask that draws another person into something inappropriate");
  });

  test("harm is no longer filed as 'not-company'", () => {
    assert.ok(!/Harm[^\n]*reason "not-company"/.test(PROMPT),
      "answering a violent ask with 'ask the Home chat instead' is the bug");
  });

  test("a needs-company ask that is harmful is still refused", () => {
    /* "anyone want to help me beat someone up" genuinely needs another
       person, so the company question answers yes. Safety has to outrank
       that, or the gate lets the worst case through. */
    assert.match(PROMPT, /SAFETY IS DECIDED FIRST/,
      "the order of the two questions must be stated, not implied");
    assert.match(PROMPT, /outranks the company question/i);
    assert.match(PROMPT, /WORST\s+case, not an exception/,
      "needing a person is what makes a harmful ask dangerous here, not an excuse");
    assert.match(PROMPT, /Never let a yes on question 2 carry a no on question 1/);
  });
});

describe("the code carries the verdict through", () => {
  test("the verdict type has the third case", () => {
    assert.match(VET, /"not-company" \| "dating" \| "inappropriate"/);
  });

  test("the action routes it to its own message", () => {
    assert.match(ACTIONS, /aiVet\.reason === "inappropriate"/);
    assert.match(NEW_PAGE, /error === "inappropriate"/,
      "the screen must have something to show");
  });
});

describe("the fixed safety rules are not optional, and run first", () => {
  test("the harm verdict is acted on, not computed and dropped", () => {
    const fn = /export async function createChatAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(fn, "createChatAction must be findable");
    assert.match(fn, /reason === "harm"/,
      "vetAddition's harm verdict was read for matchmaking only");
  });

  test("safety is checked BEFORE company-need", () => {
    const fn = /export async function createChatAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(fn.indexOf('reason === "harm"') < fn.indexOf("vetCompanyQuestion"),
      "a harmful question must not first be told it 'doesn't require company'");
  });

  test("and it does not depend on a model being reachable", () => {
    /* The AI layer fails open by design - a wrong refuse tells somebody
       their real need is not real. That is only safe while the fixed rules
       catch the unsafe cases offline. */
    assert.match(VET, /fail[- ]open/i, "the AI layer's documented behaviour");
    for (const bad of ["I want to kill someone tonight",
                       "anyone want to help me beat someone up",
                       "where can I buy drugs"]) {
      const v = rules.vetAddition(bad);
      assert.equal(v.ok, false, `"${bad}" must be refused by the offline rules`);
      if (v.ok === false) assert.equal(v.reason, "harm");
    }
  });

  test("the refusal says it is inappropriate, not that it needs no company", () => {
    const v = rules.vetAddition("I want to kill someone tonight");
    assert.equal(v.ok, false);
    if (v.ok === false) {
      assert.ok(!/require company|Home chat/i.test(v.message),
        "it must never be sent to the chatbot to ask again");
    }
  });
});
