/* PM 2026-12-16: "Response to question 'tell me where to find best
   icecreams' is incorrect. Update the system prompt to fetch the latest and
   most relevant information from credible sources to display to user with
   citations."

   A fact question about the settled-in city is answered by the model with
   the city + today's date and must carry citations; the old loose title
   matcher (one shared word) is gone - the fallback needs two shared words.

   Run: node --test tests/unit/city-answer.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { setWebSearchFetcherForTests } from "../../src/frontend/lib/webSearch.ts";
import { sanitizeCityAnswer, setCityAnswerFetcherForTests } from "../../src/frontend/lib/cityAnswer.ts";
import { setPlacesClientForTests, seedBackedPlacesStubForTests } from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);

const PROMPT = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/chatbot-city-answer.v1.md"), "utf8");

async function asNewcomer(): Promise<void> {
  const r = auth.createAccount({ email: `ca-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  areas.resetAreasForTests("city-blr", []);
  areas.setAreaFetcherForTests(async () => [
    { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
  ]);
  await areas.getAreas();
  store.setSearchArea(areas.areaByName("Koramangala")!.id);
}

function mistralReply(payload: unknown) {
  return (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
  })) as unknown as typeof fetch;
}

beforeEach(async () => {
  store.resetStore();
  setCityAnswerFetcherForTests(null);
  process.env.MISTRAL_API_KEY = "test-key";
  await asNewcomer();
});

describe("the prompt asks for latest, credible, cited information about the city only", () => {
  test("city and today's date go in, citations come out", () => {
    assert.match(PROMPT, /latest and most relevant/i);
    assert.match(PROMPT, /credible source/i);
    assert.match(PROMPT, /https URLs only/);
    assert.match(PROMPT, /Only the named city/);
    assert.match(PROMPT, /today's date/);
  });
});

describe("the sanitizer keeps only real, https citations", () => {
  test("https-only sources, capped strings, max 5", () => {
    const out = sanitizeCityAnswer({
      answer: "Try X in Koramangala.",
      sources: [
        { name: "Shop page", url: "https://example.com/shop" },
        { name: "Bad", url: "http://insecure.example/x" },
        { name: "No url" },
      ],
    });
    assert.ok(out);
    assert.equal(out.sources.length, 1, "the http link is dropped");
    assert.equal(out.sources[0].url, "https://example.com/shop");
  });

  test("garbage in, null out", () => {
    assert.equal(sanitizeCityAnswer(null), null);
    assert.equal(sanitizeCityAnswer({ sources: [] }), null);
    assert.equal(sanitizeCityAnswer("nope"), null);
  });
});

describe("an ice-cream question gets the cited city answer, not the housing item", () => {
  test("with the model available, the answer is the model's, with its sources", async () => {
    /* PM 2026-12-20: a web search now runs BEFORE the model and its
       results are the only facts the model may use, so the search has to
       be injected too - without results the call does not happen at all,
       which is the point of it. */
    process.env.BRAVE_SEARCH_API_KEY = "test-key";
    setWebSearchFetcherForTests((async () => ({
      ok: true, status: 200,
      json: async () => ({ web: { results: [
        { title: "Shop's own page", url: "https://example.com/icecream", description: "ice cream in Koramangala" },
      ] } }),
    })) as unknown as typeof fetch);
    setCityAnswerFetcherForTests(mistralReply({
      answer: "For ice cream in Bengaluru, 5th Block Koramangala has ... check current timings on the shop's page.",
      sources: [{ name: "Shop's own page", url: "https://example.com/icecream" }],
    }));
    const { request } = await store.createRequest({ questionText: "where to get the best icecreams?", arriveAtMinutes: 660 });
    assert.equal(request.status, "answered");
    const a = request.answer![0];
    assert.match(a.text, /ice cream/i, "the answer is about ice cream, not housing");
    assert.ok(!/travel time to your office/i.test(a.text), "the housing item's text must not leak in");
    assert.deepEqual(a.sources, [{ name: "Shop's own page", url: "https://example.com/icecream" }]);
  });

  test("with no model, the loose matcher no longer misfires: icecreams is not_sure", async () => {
    setCityAnswerFetcherForTests(null); // no key path returns null via no-key check
    delete process.env.MISTRAL_API_KEY;
    const { request } = await store.createRequest({ questionText: "where to get the best icecreams?", arriveAtMinutes: 660 });
    assert.equal(request.status, "not_sure", "one shared word must not match the housing item any more");
  });

  test("with no model, a question sharing two words with an item still answers from checked content", async () => {
    delete process.env.MISTRAL_API_KEY;
    const item = store.db && (await import("../../src/frontend/lib/seed.ts")).contentItems.find((c) => !c.informational)!;
    const words = item.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3).slice(0, 2);
    const q = `tell me about ${words.join(" ")} please`;
    const { request } = await store.createRequest({ questionText: q, arriveAtMinutes: 660 });
    assert.equal(request.status, "answered", `"${q}" should match "${item.title}" on two words`);
  });
});

test("AI answers are never truncated and keep all credible citations (PM 2026-12-17)", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/cityAnswer.ts"), "utf8");
  const prompt = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/chatbot-city-answer.v1.md"), "utf8");
  assert.match(src, /answer: 6000/, "the answer cap is a ceiling, not a 900-char cut");
  assert.match(src, /rec\.sources\.slice\(0, 12\)/, "up to 12 citations survive");
  assert.match(src, /max_tokens: 2600/);
  assert.match(prompt, /never cut off mid-sentence/);
  assert.match(prompt, /an answer without citations is\s+not an answer/i);
});
