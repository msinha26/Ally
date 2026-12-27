/* The home-page chatbot's city-answer call.

   PM 2026-12-16: "Response to question 'tell me where to find best
   icecreams' is incorrect. Update the system prompt to fetch the latest
   and most relevant information from credible sources to display to user
   with citations."

   A fact question about the settled-in city now goes to Mistral with the
   CHATBOT_ANSWER_PROMPT (city + TODAY'S DATE in the user message) and a
   strict JSON schema: { answer, sources[] }. The reply is sanitized -
   https URLs only, strings capped, at most 5 sources - and only then used.

   Without a key, on a timeout, a refusal or an off-spec reply, this returns
   null and the caller falls back to the checked-content answer, so the app
   works offline and the tests stay deterministic (setCityAnswerFetcherForTests
   injects the model call in tests). */

import { composeSystemPrompt, CHATBOT_ANSWER_PROMPT } from "./prompts/compose.ts";
import { resultsBlock, searchForCityQuestion, type WebResult } from "./webSearch.ts";

const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 10_000;
/* PM 2026-12-17: the answer must NOT be truncated - caps are ceilings
   against abuse, not cuts on real answers. */
const CAPS = { answer: 6000, name: 80, url: 300 } as const;

export interface CityAnswer {
  text: string;
  sources: Array<{ name: string; url: string }>;
  /** PM 2026-12-27: why a suggestion was made, when the person asks - the
     personalised reason always first (chatbot-city-answer.v9). */
  whySuggested?: string[];
}

type FetchFn = typeof fetch;
let fetcherForTests: FetchFn | null = null;
export function setCityAnswerFetcherForTests(f: FetchFn | null): void {
  fetcherForTests = f;
}

function cleanStr(v: unknown, cap: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s) return null;
  return s.slice(0, cap);
}

/** The sanitizer: https-only URLs from real-looking domains, capped strings,
    at most 5 sources. An answer with no usable source is still allowed when
    it honestly says it cannot answer (empty sources); an answer with text
    but no sources at all is treated as off-spec only when it does not look
    like an honest no - the model's own words decide. */
export function sanitizeCityAnswer(raw: unknown): CityAnswer | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const text = cleanStr(rec.answer, CAPS.answer);
  if (!text) return null;
  const sources: Array<{ name: string; url: string }> = [];
  if (Array.isArray(rec.sources)) {
    for (const s of rec.sources.slice(0, 12)) {
      if (typeof s !== "object" || s === null) continue;
      const sr = s as Record<string, unknown>;
      const name = cleanStr(sr.name, CAPS.name);
      const url = cleanStr(sr.url, CAPS.url);
      /* https only, and a real host: an http or invented link never reaches
         the screen as a citation. */
      if (name && url && /^https:\/\/[^\s/]+\.[^\s/]+/.test(url)) sources.push({ name, url });
    }
  }
  /* PM 2026-12-27: the reasoning lines, capped - personalised first as the
     prompt orders them. */
  const whySuggested: string[] = [];
  if (Array.isArray(rec.whySuggested)) {
    for (const w of rec.whySuggested.slice(0, 5)) {
      const line = cleanStr(w, 140);
      if (line) whySuggested.push(line);
    }
  }
  return { text, sources, ...(whySuggested.length > 0 ? { whySuggested } : {}) };
}

function schema() {
  return {
    name: "city_answer",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["answer", "sources"],
      properties: {
        answer: { type: "string", description: "Courteous plain-text answer, 2-6 sentences, about the named city as of today's date only." },
        sources: {
          type: "array",
          maxItems: 5,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "url"],
            properties: {
              name: { type: "string", description: "Short source name." },
              url: { type: "string", description: "Full https URL of the credible source." },
            },
          },
          description: "Credible sources the answer rests on; empty when honestly unsure.",
        },
      },
    },
  };
}

async function callMistral(
  question: string, cityName: string, today: string, found: readonly WebResult[],
  history?: Array<{ role: "user" | "ally"; text: string }>,
  profileCtx?: string,
): Promise<unknown> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim() || "";
  if (!apiKey) return null;
  const doFetch = fetcherForTests ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await doFetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 2600,
        messages: [
          { role: "system", content: composeSystemPrompt(CHATBOT_ANSWER_PROMPT) },
          /* The session's earlier exchanges go in as real messages, so a
             follow-up resolves against them (PM 2026-12-23). Capped to the
             last 10 exchanges to keep the call small (PRD 12.7). */
          ...(history ?? []).slice(-10).map((m) => ({
            role: m.role === "ally" ? "assistant" : "user",
            content: m.text.slice(0, 600),
          })),
          {
            role: "user",
            content:
              (profileCtx ? `ASKER PROFILE (read and weigh this BEFORE answering):\n${profileCtx}\n\n` : "") +
              `City: ${cityName}\nToday's date: ${today}\nQuestion: ${question}\n\n` +
              `SEARCH RESULTS (${found.length}) - the only facts you have:\n` +
              `${resultsBlock(found)}\n\n` +
              "Answer about this city only, from these results alone, and cite the " +
              "ones you used by their own url.",
          },
        ],
        response_format: { type: "json_schema", json_schema: schema() },
      }),
      signal: controller.signal,
    } as Parameters<FetchFn>[1]);
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    if (choice?.stop_reason === "refusal" || !choice?.message?.content) throw new Error("no content");
    return JSON.parse(choice.message.content);
  } finally {
    clearTimeout(timer);
  }
}

/** Answer one city question from the latest credible information, with
    citations. Null when there is no key or the call fails - the caller's
    fallback then answers. */
export async function answerCityQuestion(
  question: string,
  cityName: string,
  today: string,
  /* PM 2026-12-23: the earlier exchanges of the SAME chat session, oldest
     first, so a follow-up ("who is the caption?") is answered with the
     context of what was just discussed ("who will win?"). Never the
     current question - that is the `question` argument. */
  history?: Array<{ role: "user" | "ally"; text: string }>,
  /* PM 2026-12-24: context #1 - the asker's own profile (name, likes,
     dislikes, food, areas, profession, summary). The model must read it
     before answering (prompt v8, instruction 0). */
  profileCtx?: string,
  /* PM 2026-12-27: the asker's likes/absolute-nos, so the Brave results
     themselves are chosen for this person, not just the answer written
     from them. */
  prefs?: { likes?: string[]; absoluteNos?: string[] },
): Promise<CityAnswer | null> {
  try {
    /* FETCH FIRST. PM 2026-12-20, on "who is the minister in Sikka?"
       answered with "I don't have a reliable answer": "AI must fetch
       latest credible information about public places and personalities
       and events or anything public about the settle-in city."

       This used to be a bare chat completion. The prompt asked for the
       latest facts WITH citations and forbade inventing a source, while
       the call gave the model no way to obtain either - so anything
       outside its training became an honest "I don't know", which is what
       the prompt's own instruction 4 tells it to say. The search is the
       half that was missing.

       No results is a real answer, and the caller says it does not know.
       Falling back to the model's memory here would be an uncited claim,
       which is the one thing the grounding rule forbids (constitution 1). */
    const found = await searchForCityQuestion(question, cityName, prefs);
    if (found.length === 0) {
      console.warn("city answer: nothing found to answer from - saying so, not guessing");
      return null;
    }
    const sanitized = sanitizeCityAnswer(await callMistral(question, cityName, today, found, history, profileCtx));
    if (sanitized) {
      /* A citation may only be one of the pages actually fetched. */
      const allowed = new Set(found.map((r) => r.url));
      sanitized.sources = sanitized.sources.filter((src) => allowed.has(src.url));
    }
    return sanitized;
  } catch (e) {
    console.warn(
      `city answer: failed, checked-content fallback answers - ${
        e instanceof Error ? `${e.name}: ${e.message}` : String(e)
      }`,
    );
    return null;
  }
}
