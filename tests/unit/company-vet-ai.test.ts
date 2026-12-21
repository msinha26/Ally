/* PM 2026-12-17: "DON'T RELY ON KEYWORDS ONLY. USE AI INTELLIGENCE to assess
 * whether a question requires company or not." The AI layer (company-need.v1
 * prompt via Mistral) runs after the keyword layer in createChatAction and
 * fails open on outage.

   Run: node --test tests/unit/company-vet-ai.test.ts */

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vetCompanyWithAI, setCompanyVetFetcherForTests } from "../../src/frontend/lib/companyVet.ts";
import { COMPANY_NEED_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const SRC = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/companyVet.ts"), "utf8");
/* The LIVE prompt, followed through the pointer rather than named here, so
   a version bump is one edit (2026-12-20: the file was hard-coded in two
   places and v1.md's own header already read "company-need.v2"). */
const PROMPT = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", COMPANY_NEED_PROMPT), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");

function aiSaying(payload: unknown) {
  return (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
  })) as unknown as typeof fetch;
}

beforeEach(() => { process.env.MISTRAL_API_KEY = "test-key"; setCompanyVetFetcherForTests(null); });
afterEach(() => { setCompanyVetFetcherForTests(null); delete process.env.MISTRAL_API_KEY; });

describe("the AI company-need layer", () => {
  test("the prompt has the required structure: role, goal, instructions, constraints, guardrails, examples, output", () => {
    for (const section of ["## Role", "## Goal", "## Instructions", "## Constraints", "## Guardrails", "## Examples", "## Output"]) {
      assert.ok(PROMPT.includes(section), `prompt has ${section}`);
    }
    assert.match(PROMPT, /reiki center/);
    assert.match(PROMPT, /netflix/i);
    assert.match(PROMPT, /This question doesn't require company - Ally can answer it in the Home chat\. Please revise your question\./);
    assert.match(PROMPT, /Ally is not a dating platform/);
    assert.match(SRC, /response_format: \{ type: "json_object" \}/);
    /* import.meta.dirname is undefined in the Next server bundle - the
       prompt must load cwd-relative like prompts/compose.ts does. */
    const codeOnly = SRC.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!codeOnly.includes("import.meta.dirname"), "no import.meta.dirname in code (crashes the Next bundle)");
    assert.match(SRC, /composeSystemPrompt\(COMPANY_NEED_PROMPT\)/);
    assert.match(PROMPT, /\{\{_guardrails\.md\}\}/, "the raw prompt composes the shared guardrails");
  });

  test("THE AI READS IT FIRST; the keyword rule answers only when it cannot", () => {
    /* INVERTED 2026-12-21. PM: "Ensure that AI reads what the user has
       written in the 'Find Company' textbox to evaluate whether the user
       needs company to talk about something relevant or he needs company
       to go out for valid errands etc."

       The keyword rule used to refuse before the model was ever asked,
       and a substring cannot tell those two apart from a trivia
       question - which is how "Somebody who is, you know, working in a
       startup" was refused for containing "who is". */
    assert.match(ACTIONS, /companyVetAI\.vetCompanyWithAI\(questionText\)/);
    assert.match(ACTIONS, /rules\.vetCompanyQuestion\(questionText\)/);
    assert.ok(ACTIONS.indexOf("vetCompanyWithAI(questionText)") < ACTIONS.indexOf("vetCompanyQuestion(questionText)"),
      "the reader reads first; the keyword rule is the offline fallback");
    assert.match(ACTIONS, /if \(!aiVet\.read\) \{\s*\n\s*const companyVet = rules\.vetCompanyQuestion\(questionText\);/,
      "the keyword verdict is consulted ONLY when the model could not be asked");
  });

  test("but SAFETY is still decided in code, above both of them", () => {
    /* It may never fail open: no key, no network, still refused
       (constitution 8 - safety first). */
    assert.ok(ACTIONS.indexOf("rules.vetAddition(questionText)") < ACTIONS.indexOf("vetCompanyWithAI(questionText)"));
  });

  test("a model that cannot be asked says so, rather than silently allowing", () => {
    assert.match(SRC, /if \(!apiKey \|\| !text\.trim\(\)\) return \{ ok: true, read: false \};/);
    assert.match(SRC, /\} catch \{\s*\n\s*return \{ ok: true, read: false \};/);
    assert.match(SRC, /return \{ ok: true, read: true, kind \};/);
  });

  test("AI refusal (not-company) is honoured with the revise message", async () => {
    setCompanyVetFetcherForTests(aiSaying({
      ok: false, reason: "not-company",
      message: "This question doesn't require company - Ally can answer it in the Home chat. Please revise your question.",
    }));
    const v = await vetCompanyWithAI("what netflix series to watch?");
    assert.ok(v.ok === false && v.reason === "not-company");
    assert.match(v.ok === false ? v.message : "", /Please revise your question\./);
  });

  test("AI dating refusal maps to the dating error", async () => {
    setCompanyVetFetcherForTests(aiSaying({ ok: false, reason: "dating", message: "no" }));
    const v = await vetCompanyWithAI("looking for a date");
    assert.ok(v.ok === false && v.reason === "dating");
  });

  test("AI allow passes; no key or outage FAILS OPEN (allow)", async () => {
    setCompanyVetFetcherForTests(aiSaying({ ok: true }));
    assert.ok((await vetCompanyWithAI("looking to connect with someone reiki")).ok === true);
    delete process.env.MISTRAL_API_KEY;
    assert.ok((await vetCompanyWithAI("anything at all")).ok === true, "no key -> allow");
    process.env.MISTRAL_API_KEY = "test-key";
    setCompanyVetFetcherForTests((async () => { throw new Error("offline"); }) as unknown as typeof fetch);
    assert.ok((await vetCompanyWithAI("anything at all")).ok === true, "outage -> allow");
  });
});
