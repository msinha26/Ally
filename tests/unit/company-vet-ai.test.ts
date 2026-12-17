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

const SRC = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/companyVet.ts"), "utf8");
const PROMPT = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/company-need.v1.md"), "utf8");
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
    assert.match(SRC, /composeSystemPrompt\("company-need\.v1\.md"\)/);
    assert.match(PROMPT, /\{\{_guardrails\.md\}\}/, "the raw prompt composes the shared guardrails");
  });

  test("the action runs the AI vet after the keyword vet", () => {
    assert.match(ACTIONS, /rules\.vetCompanyQuestion\(questionText\)/);
    assert.match(ACTIONS, /companyVetAI\.vetCompanyWithAI\(questionText\)/);
    assert.ok(ACTIONS.indexOf("vetCompanyQuestion(questionText)") < ACTIONS.indexOf("vetCompanyWithAI(questionText)"),
      "keyword layer first, AI layer second");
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
