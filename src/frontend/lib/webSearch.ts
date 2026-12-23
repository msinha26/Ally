/* Web search, for grounding the home chatbot's city answers.
 *
 * PM 2026-12-16: "Update the system prompt to fetch the latest and most
 * relevant information from credible sources to display to user with
 * citations." PM 2026-12-20, on "who is the minister in Sikka?" answered
 * with "I don't have a reliable answer": "AI must fetch latest credible
 * information about public places and personalities and events or anything
 * public about the settle-in city."
 *
 * The 12-16 instruction was carried out as a PROMPT change alone, and a
 * prompt cannot fetch. The call was a plain chat completion with no tools:
 * the model was asked for current, citable facts with no way to obtain
 * one, so for anything outside its training it did the only honest thing
 * its own instruction 4 allows and said it did not know.
 *
 * This is the missing half. The question goes to a web search first, and
 * the model answers FROM those results and cites their URLs - so every
 * fact traces to something actually fetched (constitution rule 1) instead
 * of to the model's memory.
 *
 * Brave, because it is the search provider the project already has a key
 * and an allowlist entry for (integrations/index.ts, events.search).
 */

export interface WebResult {
  title: string;
  url: string;
  /** Brave's own snippet. The model reads these, never the page. */
  description: string;
  /** When Brave believes the page was published, when it says. */
  age: string | null;
}

const TIMEOUT_MS = 6_000;
/** Enough to answer from, few enough to stay inside the reply budget. */
const MAX_RESULTS = 6;

type FetchFn = typeof fetch;
let fetcherForTests: FetchFn | null = null;
/** Tests inject the search, so the suites never reach the network. */
export function setWebSearchFetcherForTests(f: FetchFn | null): void {
  fetcherForTests = f;
}

function clean(v: unknown, cap: number): string {
  return typeof v === "string" ? v.trim().slice(0, cap) : "";
}

/** The results worth showing a model: a real https URL, a title, and
 *  something to read. Anything else is dropped rather than patched. */
export function sanitizeResults(raw: unknown): WebResult[] {
  const list = (raw as { web?: { results?: unknown[] } })?.web?.results;
  if (!Array.isArray(list)) return [];
  const out: WebResult[] = [];
  for (const r of list) {
    if (typeof r !== "object" || r === null) continue;
    const rec = r as Record<string, unknown>;
    const url = clean(rec.url, 300);
    const title = clean(rec.title, 200);
    const description = clean(rec.description, 600);
    if (!/^https:\/\/[^\s/]+\.[^\s/]+/.test(url) || !title) continue;
    out.push({ title, url, description, age: clean(rec.page_age ?? rec.age, 40) || null });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

/** What the model is shown: numbered results, each with its own URL, so a
 *  citation can only ever be one of these. */
export function resultsBlock(results: readonly WebResult[]): string {
  return results
    .map((r, i) =>
      `[${i + 1}] ${r.title}\n    url: ${r.url}` +
      `${r.age ? `\n    published: ${r.age}` : ""}` +
      `${r.description ? `\n    ${r.description}` : ""}`)
    .join("\n");
}

/** Search the web for one question about one city.
 *
 *  An empty list is a real answer - no key, an outage, or nothing found -
 *  and the caller must then say it does not know rather than fall back on
 *  the model's memory. That is the whole point: an uncited claim is
 *  exactly what the grounding rule forbids. */
export async function searchForCityQuestion(
  question: string, cityName: string,
): Promise<WebResult[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim() || "";
  if (!key || !question.trim()) return [];
  const q = `${question.trim()} ${cityName}`.slice(0, 380);
  const doFetch = fetcherForTests ?? fetch;
  try {
    const res = await doFetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${MAX_RESULTS}`,
      {
        headers: { "X-Subscription-Token": key, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      } as Parameters<FetchFn>[1],
    );
    if (!res.ok) {
      console.warn(`city answer: web search ${res.status} - answering without it`);
      return [];
    }
    return sanitizeResults(await res.json());
  } catch (e) {
    console.warn("city answer: web search failed -",
      e instanceof Error ? e.message : String(e));
    return [];
  }
}
