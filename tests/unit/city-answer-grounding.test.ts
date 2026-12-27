/* PM 2026-12-20: "who is the minister in Sikka?" -> "I'm sorry, I don't
   have a reliable answer for that right now."  Expected: "AI must fetch
   latest credible information about public places and personalities and
   events or anything public about the settle-in city and after analysis
   surface the details to user in natural language."
 
   The app was doing exactly what it had been built to do. PM 2026-12-16
   asked it to "fetch the latest ... from credible sources", and that was
   carried out as a PROMPT change: the prompt demanded current facts WITH
   citations and forbade inventing a source, while the call underneath was
   a bare chat completion - no tools, no search, nothing to fetch with. So
   for anything outside the model's training, the prompt's own instruction
   4 applied and it said it did not know. A prompt cannot fetch.
 
   A web search now runs first and the model answers FROM its results, so
   every fact traces to something actually fetched (constitution 1) rather
   than to the model's memory. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  resultsBlock, sanitizeResults, searchForCityQuestion, setWebSearchFetcherForTests,
} from "../../src/frontend/lib/webSearch.ts";
import { answerCityQuestion, setCityAnswerFetcherForTests } from "../../src/frontend/lib/cityAnswer.ts";
import { CHATBOT_ANSWER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PROMPT = readFileSync(join(root, "lib", "prompts", CHATBOT_ANSWER_PROMPT), "utf8");
const CITY = readFileSync(join(root, "lib", "cityAnswer.ts"), "utf8");

const braveSaying = (results: unknown[]) => (async () => ({
  ok: true, status: 200, json: async () => ({ web: { results } }),
})) as unknown as typeof fetch;

const modelSaying = (payload: unknown) => (async () => ({
  ok: true, status: 200,
  json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
})) as unknown as typeof fetch;

afterEach(() => { setWebSearchFetcherForTests(null); setCityAnswerFetcherForTests(null); });

describe("the search runs, and only real pages survive it", () => {
  test("http, missing titles and junk are dropped, never patched", () => {
    const out = sanitizeResults({ web: { results: [
      { title: "Good", url: "https://example.in/a", description: "d", page_age: "2026-12-01" },
      { title: "Insecure", url: "http://example.in/b", description: "d" },
      { title: "", url: "https://example.in/c" },
      { url: "https://example.in/d" },
      "nonsense",
    ] } });
    assert.deepEqual(out.map((r) => r.url), ["https://example.in/a"]);
    assert.equal(out[0]!.age, "2026-12-01");
  });

  test("the block the model reads carries each url with its result", () => {
    const block = resultsBlock([
      { title: "MLA list", url: "https://gujaratassembly.gov.in/x", description: "Sikka seat", age: null },
    ]);
    assert.match(block, /\[1\] MLA list/);
    assert.match(block, /url: https:\/\/gujaratassembly\.gov\.in\/x/);
  });

  test("no key, or a failure, is an empty list - never a throw", async () => {
    const key = process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    assert.deepEqual(await searchForCityQuestion("who is the minister?", "Sikka"), []);
    process.env.BRAVE_SEARCH_API_KEY = "test-key";
    setWebSearchFetcherForTests((async () => { throw new Error("network"); }) as unknown as typeof fetch);
    assert.deepEqual(await searchForCityQuestion("who is the minister?", "Sikka"), []);
    if (key === undefined) delete process.env.BRAVE_SEARCH_API_KEY; else process.env.BRAVE_SEARCH_API_KEY = key;
  });
});

describe("the answer is built from what was fetched", () => {
  test("a public figure IS answered when the search finds them", async () => {
    process.env.BRAVE_SEARCH_API_KEY = "test-key";
    process.env.MISTRAL_API_KEY = "test-key";
    setWebSearchFetcherForTests(braveSaying([
      { title: "Sikka MLA", url: "https://gujaratassembly.gov.in/sikka", description: "the sitting member" },
    ]));
    setCityAnswerFetcherForTests(modelSaying({
      answer: "The results name the sitting MLA for the Sikka seat in Jamnagar district.",
      sources: [{ name: "Gujarat Assembly", url: "https://gujaratassembly.gov.in/sikka" }],
    }));
    const out = await answerCityQuestion("who is the minister?", "Sikka", "2026-12-20");
    assert.ok(out, "this question used to be unanswerable");
    assert.match(out.text, /Sikka/);
    assert.equal(out.sources.length, 1);
  });

  test("a citation the search never returned is dropped", async () => {
    /* The one way an invented source could still reach a screen. */
    process.env.BRAVE_SEARCH_API_KEY = "test-key";
    process.env.MISTRAL_API_KEY = "test-key";
    setWebSearchFetcherForTests(braveSaying([
      { title: "Real", url: "https://real.example.in/a", description: "d" },
    ]));
    setCityAnswerFetcherForTests(modelSaying({
      answer: "Something.",
      sources: [
        { name: "Real", url: "https://real.example.in/a" },
        { name: "Invented", url: "https://invented.example.in/b" },
      ],
    }));
    const out = await answerCityQuestion("q", "Sikka", "2026-12-20");
    assert.deepEqual(out?.sources.map((s) => s.url), ["https://real.example.in/a"]);
  });

  test("nothing found means it says so - never the model's memory", async () => {
    process.env.BRAVE_SEARCH_API_KEY = "test-key";
    process.env.MISTRAL_API_KEY = "test-key";
    setWebSearchFetcherForTests(braveSaying([]));
    let modelCalled = false;
    setCityAnswerFetcherForTests((async () => { modelCalled = true; throw new Error("should not be called"); }) as unknown as typeof fetch);
    assert.equal(await answerCityQuestion("q", "Sikka", "2026-12-20"), null);
    assert.equal(modelCalled, false, "an uncited claim is what the grounding rule forbids");
  });
});

describe("the wiring and the contract", () => {
  test("the search happens BEFORE the model call", () => {
    assert.ok(CITY.indexOf("searchForCityQuestion") < CITY.indexOf("callMistral(question, cityName, today, found, history, profileCtx)"),
      "the model must be given the results, not asked to recall them");
  });

  test("the results are in the user message", () => {
    assert.match(CITY, /SEARCH RESULTS \(\$\{found\.length\}\)/);
    assert.match(CITY, /resultsBlock\(found\)/);
  });

  test("the prompt says the results are the only facts", () => {
    assert.match(PROMPT, /THE RESULTS ARE YOUR ONLY FACTS/);
    assert.match(PROMPT, /NEVER FROM MEMORY/);
    assert.match(PROMPT, /public figures/i, "the case that was reported");
    assert.match(PROMPT, /WHEN THE RESULTS DISAGREE/, "civic roles change");
  });

  test("and still answers in natural language, about this city only", () => {
    assert.match(PROMPT, /in natural language/);
    assert.match(PROMPT, /I am sorry\. I can respond to questions pertaining to \{city\} only\./);
  });
});

describe("what people say, including about safety (PM 2026-12-20)", () => {
  /* "Till the time we don't have enough people on the platform, the AI can
     fetch information from credible sources in the web about what people
     are saying or any credible article and give answer basis that, and
     mention the source of the information."

     Ally is built to answer "which areas are safe?" with LOCALS. Until
     enough of them are here there is nobody to ask, and refusing outright
     left a newcomer with nothing. The distinction that makes this safe is
     reporting versus judging - and it has to be stated, because the shared
     guardrail forbids the second and the model must not have to guess
     which one is being asked of it. */

  test("the shared guardrail is NOT weakened - it still binds every prompt", () => {
    const guard = readFileSync(join(root, "lib", "prompts", "_guardrails.md"), "utf8");
    assert.match(guard, /gives its own safety judgement; safety flags come only from verified/,
      "curation and the picks writer rely on this line too");
  });

  test("the chatbot may report an attributed claim, and says so in those words", () => {
    assert.match(PROMPT, /YOU NEVER GIVE A VERDICT OF YOUR OWN/);
    assert.match(PROMPT, /YOU MAY REPORT WHAT A CREDIBLE SOURCE SAYS, and reporting is not judging/);
    assert.match(PROMPT, /Attribute it IN THE SENTENCE/);
  });

  test("it must say how old the claim is, and when sources disagree", () => {
    assert.match(PROMPT, /SAY HOW OLD IT IS/);
    assert.match(PROMPT, /DISAGREE/);
  });

  test("never a guarantee, and never personal-safety advice in the moment", () => {
    assert.match(PROMPT, /NEVER A GUARANTEE/);
    assert.match(PROMPT, /emergency help, not a chatbot summary/);
  });

  test("the interim reason is recorded, so it can be revisited", () => {
    assert.match(PROMPT, /till the time we don't have enough\s+people on the platform/i,
      "quoted, so the day locals are here the rule can be found and changed");
    assert.match(PROMPT, /answer a question like "which areas are safe\?" with\s+LOCALS/);
  });

  test("the same shape covers reputation and opinion generally", () => {
    assert.match(PROMPT, /Report\s+and attribute; do not pronounce/);
  });
});


describe("PM 2026-12-23: the session's earlier exchanges travel with the question", () => {
  const at = (...p: string[]) => join(import.meta.dirname, "..", "..", ...p);
  test("answerCityQuestion takes a history and callMistral puts it in the messages", () => {
    const src = readFileSync(at("src", "frontend", "lib", "cityAnswer.ts"), "utf8");
    assert.match(src, /history\?: Array<\{ role: "user" \| "ally"; text: string \}>/);
    assert.match(src, /\.\.\.\(history \?\? \[\]\)\.slice\(-10\)\.map/);
    assert.match(src, /role: m\.role === "ally" \? "assistant" : "user"/);
  });

  test("chatbotAsk builds the history from the session's earlier messages", () => {
    const store = readFileSync(at("src", "frontend", "lib", "store.ts"), "utf8");
    assert.match(store, /const history = s\.messages[\s\S]*?answerCityQuestion\(question, cityName, seed\.TODAY\(\), history, profileCtx, \{/);
  });

  test("the live prompt tells the model to resolve follow-ups from the session", () => {
    const p = readFileSync(at("src", "frontend", "lib", "prompts", "chatbot-city-answer.v10.md"), "utf8");
    assert.match(p, /Follow-up questions \(PM 2026-12-23\)/);
    assert.match(p, /resolve it from\s+those earlier exchanges/i);
  });
});
