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
export function sanitizeResults(raw: unknown, cap: number = MAX_RESULTS): WebResult[] {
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
    if (out.length >= cap) break;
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

/** PM 2026-12-27: re-rank raw results by the person's profile. Likes/interests
 *  matching the title or snippet score up; absolute-nos score down hard and
 *  can never be promoted above a non-matching result. Pure function of the
 *  results and the two lists, so tests pin it directly. */
export function rankResultsByProfile(
  results: readonly WebResult[],
  likes: string[],
  absoluteNos: string[],
): WebResult[] {
  const like = likes.map((t) => t.toLowerCase()).filter(Boolean);
  const no = absoluteNos.map((t) => t.toLowerCase()).filter(Boolean);
  return [...results]
    .map((r) => {
      const hay = `${r.title} ${r.description}`.toLowerCase();
      let score = 0;
      for (const t of like) if (hay.includes(t)) score += 2;
      for (const t of no) if (hay.includes(t)) score -= 100;
      return { r, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.r);
}

/** Search the web for one question about one city.
 *
 *  An empty list is a real answer - no key, an outage, or nothing found -
 *  and the caller must then say it does not know rather than fall back on
 *  the model's memory. That is the whole point: an uncited claim is
 *  exactly what the grounding rule forbids.
 *
 *  PM 2026-12-27: prefs (the person's likes/interests) are added to the query
 *  AND used to re-rank what comes back, so the results shown to the AI are
 *  the ones that fit this person - never their absolute-nos. */
export async function searchForCityQuestion(
  question: string, cityName: string,
  prefs?: { likes?: string[]; absoluteNos?: string[] },
): Promise<WebResult[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim() || "";
  if (!key || !question.trim()) return [];
  /* PM 2026-12-27: THE QUESTION IS THE QUERY. 8ecc85a appended the
     person's top likes here, and measured against the live Brave API with
     a real profile (likes: acting, dance):

       "I want to know of good acting classes in anand Anand Acting dance"
          -> #1 "Top Dance Classes For Bollywood in Anand"
       "I want to know of good acting classes in anand"
          -> #1 "Acting Schools in Anand | Acting Classes Anand"

     So her side interest pushed DANCE to the top of an ACTING question,
     and Ally then said it had no reliable answer - correctly, because
     dance-class results do not answer a question about acting classes.
     The same injection is why a meaningless "test" produced a confident
     recommendation: "test Anand Acting dance" is a meaningful search even
     though "test" is not a question.

     Interests belong in how results are ORDERED (rankResultsByProfile
     still does that, and still demotes an absolute-no), never in what was
     asked. And the city is only added when the question does not already
     name it - "acting classes in anand Anand" searched it twice. */
  const asked = question.trim();
  const namesCity = cityName.trim() !== ""
    && asked.toLowerCase().includes(cityName.trim().toLowerCase());
  const q = (namesCity ? asked : `${asked} ${cityName}`).trim().slice(0, 380);
  const doFetch = fetcherForTests ?? fetch;
  try {
    const res = await doFetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${prefs ? 20 : MAX_RESULTS}`,
      {
        headers: { "X-Subscription-Token": key, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      } as Parameters<FetchFn>[1],
    );
    if (!res.ok) {
      console.warn(`city answer: web search ${res.status} - answering without it`);
      return [];
    }
    const raw = sanitizeResults(await res.json(), prefs ? 20 : MAX_RESULTS);
    /* Fetch more than shown, then let the profile choose what is shown. */
    return rankResultsByProfile(raw, prefs?.likes ?? [], prefs?.absoluteNos ?? []).slice(0, MAX_RESULTS);
  } catch (e) {
    console.warn("city answer: web search failed -",
      e instanceof Error ? e.message : String(e));
    return [];
  }
}
