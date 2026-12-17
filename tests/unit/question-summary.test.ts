/* PM 2026-12-16: "TEST cannot be summarised to 'A newcomer is looking for a
   balanced, easy-to-navigate city with social and quiet spots to settle
   comfortably.'" - the AI summary restated a generic persona instead of the
   user's actual entered/spoken question. The prompt now requires restating
   THE USER'S OWN ASK; the city/personality context must never replace it.

   Run: node --test tests/unit/question-summary.test.ts */

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { summarizeQuestion, setSummaryFetcherForTests, INSUFFICIENT_INPUT_SUMMARY } from "../../src/frontend/lib/questionSummary.ts";

const SRC = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/questionSummary.ts"), "utf8");

function mistralSaying(text: string) {
  return (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: text } }] }),
  })) as unknown as typeof fetch;
}

beforeEach(() => {
  process.env.MISTRAL_API_KEY = "test-key";
  setSummaryFetcherForTests(null);
});

afterEach(() => {
  setSummaryFetcherForTests(null);
  delete process.env.MISTRAL_API_KEY;
});

describe("the prompt makes the model restate the user's own ask", () => {
  test("no forced generic prefix; context must not replace the ask", () => {
    assert.ok(!SRC.includes("starting with 'A newcomer is looking for'"),
      "the forced generic prefix is gone");
    assert.match(SRC, /restate what THEY/);
    assert.match(SRC, /Never summarize the CONTEXT or let it replace the MESSAGE/);
    assert.match(SRC, /User input insufficient for summary generation/);
    assert.match(SRC, /Never a generic description/);
  });

  test("the model's restatement of the actual question is what comes back", async () => {
    let seenUser = "";
    setSummaryFetcherForTests((async (_url: unknown, init?: { body?: string }) => {
      const body = JSON.parse(String(init?.body));
      seenUser = body.messages[1].content as string;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "someone to go grocery shopping with this weekend" } }],
        }),
      };
    }) as unknown as typeof fetch);
    const out = await summarizeQuestion(
      "hey anyone up for grocery shopping this weekend??",
      { city: "Vijayawada", personality: "ambivert, steady" },
    );
    assert.equal(out, "someone to go grocery shopping with this weekend",
      "the summary is the user's ask, not a persona line");
    assert.ok(seenUser.includes('MESSAGE: "hey anyone up for grocery shopping this weekend??"'),
      "the user's own words are the labelled MESSAGE");
    assert.ok(seenUser.includes("CONTEXT (background only"), "the city rides as labelled CONTEXT only");
  });

  test("no key: the fallback is the question's own first sentence, never a persona line", async () => {
    delete process.env.MISTRAL_API_KEY;
    const out = await summarizeQuestion("looking for a 2 BHK with parking near the office. Any leads?");
    assert.equal(out, "looking for a 2 BHK with parking near the office.",
      "the fallback keeps the user's own words");
  });

  test("a rambling model reply is capped", async () => {
    setSummaryFetcherForTests(mistralSaying("word ".repeat(80)));
    const out = await summarizeQuestion("any good biryani within 5 km?");
    assert.ok(out.length <= 161, `capped, got ${out.length}`);
  });
});

describe("junk input gets the fixed insufficient-input summary (PM 2026-12-16)", () => {
  test("with a model, the prompt demands the exact sentence", async () => {
    setSummaryFetcherForTests(mistralSaying(INSUFFICIENT_INPUT_SUMMARY));
    const out = await summarizeQuestion("ABC ABC", { city: "Vijayawada", personality: "steady" });
    assert.equal(out, "User input insufficient for summary generation.");
  });

  test("without a key, junk input also gets the fixed sentence - never a persona line", async () => {
    delete process.env.MISTRAL_API_KEY;
    assert.equal(await summarizeQuestion("ABC ABC"), INSUFFICIENT_INPUT_SUMMARY);
    assert.equal(await summarizeQuestion("..."), INSUFFICIENT_INPUT_SUMMARY);
    assert.notEqual(await summarizeQuestion("any good biryani within 5 km?"), INSUFFICIENT_INPUT_SUMMARY);
  });
});
