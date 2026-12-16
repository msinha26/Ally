/* AI call 5, the Picks writer (HLD section 8) — its RANKING half.
 *
 * PM 2026-12-10: "Ensure that the recommendation that we are providing to
 * the user in the curation list depends upon the area that he has selected
 * as well as the personality of the user, the preferences of the user ...
 * it will then read the profile information or the past feedback of the
 * user, which he liked, and then it will suggest, and then it will kind of
 * sort and decide which recommendations to show the user."
 *
 * Everything but the sort already existed in store.buildPicksAsync: the
 * area decides where Ally fetches, taste.tasteSignals already reads the
 * personality, the interests, the learned lines and the places the person
 * liked, and the hard filters already strip anything on their absolute-no
 * list. What was missing is this: the model's judgement about which of the
 * survivors this person would actually want.
 *
 * WHAT THIS MAY AND MAY NOT DO, because the constitution is specific:
 *   - It only ORDERS. Every distance, hour, price and rating beside a pick
 *     is still substituted by code from the Places payload (rule 1), and
 *     the sentence beside it is still written by writeReason under
 *     rejectModelFacts. Nothing the model returns reaches a screen as text.
 *   - It cannot invent a place. Only ids from the candidate list survive;
 *     an id that was not given is dropped, and any candidate the model
 *     omitted is appended in the order code already ranked it, so a
 *     forgetful reply can never make a place disappear.
 *   - The hard filters are NOT its business and never travel to it (rule
 *     6: fixed rules live in code). It never sees the absolute-no list, and
 *     it is given no chance to put back something those removed.
 *   - Without a key, or on any failure, the deterministic taste.fitFor
 *     order stands exactly as before. There is no silent degradation: the
 *     fallback IS the previous behaviour.
 *   - It is started by the app server at a fixed step, and starts nothing
 *     itself (rule 9, ADR-0004).
 */

import { composeSystemPrompt, PICKS_WRITER_PROMPT } from "./prompts/compose.ts";

/* The key is read PER CALL, not at module load (the same rule as the
   clarify and summarize routes): a key added to .env.local is picked up
   without restarting the process. */
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
/* 10 s: the 2026-12-16 truncation bug was max_tokens, not the timeout - the
   reply budget below now scales, so a healthy reply finishes well inside this.
   Keeping the timeout tight matters because /home awaits the ranker on the
   login path (PM 2026-12-16: "User Login takes > 30 seconds"; a hanging
   endpoint must not cost 20 s per rail). */
const TIMEOUT_MS = 10_000;

export interface RankCandidate {
  id: string;
  name: string;
  categories: string[];
  qualities: string[];
  /* The values the Places payload actually returned. The model may WEIGH
     these - a closer, cheaper, better-reviewed place is a better answer -
     but it may never emit one: the reply schema holds ids and nothing
     else, and every number beside a pick is substituted by code from this
     same payload (rule 1). Seeing a fact and stating one are different
     things, and only the second is forbidden. */
  distanceM: number;
  rating: number | null;
  reviewCount: number | null;
  priceMinor: number | null;
}

export interface RankPerson {
  question: string;
  personality: string | null;
  interests: string[];
  learnings: string[];
  likedQualities: string[];
  /* The rest of the profile that bears on where someone wants to be.
     NOT here, deliberately: gender and age, which no suggestion may ever
     turn on (constitution 3); the absolute-no list, which is a hard
     filter already applied in code and never a ranking penalty (R-13);
     and the private summary, which is the whole profile in prose and
     would carry the first two in through the back door. */
  vegetarian: boolean | null;
  drinks: string;
  budgetMinor: number | null;
  movedWith: string | null;
  stayLength: string | null;
}

/** The candidate list as the model sees it: an id and the describable
 *  qualities, never a number. A rating or a price in the prompt is a fact
 *  the model could echo back into a sentence, and rule 1 keeps every fact
 *  on the code side of the line. */
function userMessage(candidates: RankCandidate[], person: RankPerson): string {
  const rupees = (minor: number | null) => (minor === null ? "" : `about Rs ${Math.round(minor / 100)}`);
  const km = (m: number) => (m < 950 ? "under 1 km" : `${Math.round(m / 100) / 10} km`);
  const lines = [
    `They asked: ${person.question || "(nothing in particular)"}`,
    person.personality ? `Their personality: ${person.personality}` : "",
    person.interests.length ? `What they are interested in: ${person.interests.join(", ")}` : "",
    person.likedQualities.length
      ? `What they have liked before: ${person.likedQualities.join(", ")}` : "",
    person.learnings.length ? `What Ally has learned about them: ${person.learnings.join("; ")}` : "",
    person.vegetarian === null ? "" : `They are ${person.vegetarian ? "vegetarian" : "not vegetarian"}.`,
    person.drinks ? `What they drink: ${person.drinks}` : "",
    person.budgetMinor ? `What they usually spend at a time: ${rupees(person.budgetMinor)}` : "",
    person.movedWith ? `Who they moved with: ${person.movedWith}` : "",
    person.stayLength ? `How long they are staying: ${person.stayLength}` : "",
    "",
    "CANDIDATES, already filtered and already in Ally's own order.",
    "The figures are what the places API returned. Weigh them; never repeat them.",
    ...candidates.map((c) => {
      const about = [c.categories.join(", "), c.qualities.join(", ")].filter(Boolean).join(" — ");
      const facts = [
        km(c.distanceM),
        c.rating === null ? "" : `rated ${c.rating}${c.reviewCount ? ` by ${c.reviewCount}` : ""}`,
        rupees(c.priceMinor),
      ].filter(Boolean).join(", ");
      return `- ${c.id}: ${c.name}${about ? ` (${about})` : ""}${facts ? ` [${facts}]` : ""}`;
    }),
  ];
  return lines.filter((l) => l !== "").join("\n");
}

function orderSchema() {
  return {
    name: "picks_order",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["order", "why"],
      properties: {
        order: {
          type: "array",
          items: { type: "string" },
          description: "Every candidate id given, once each, best first.",
        },
        why: {
          /* PM 2026-12-14: "AI model needs to provide reasoning because
             AI model decides on recommendation." It chooses the order,
             so it says why - the constitution's own division of labour
             (rule 1): code fills the figures, the model writes the
             words around them. A fixed sentence in code still answers
             when there is no key, or when the model says nothing it
             can back. */
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "because"],
            properties: {
              id: { type: "string", description: "One of the candidate ids." },
              because: {
                type: "string",
                description:
                  "Why THIS person, in under 60 characters, grounded in something they "
                  + "told Ally - \"you sketch and paint\", \"you moved with a pet\". NO "
                  + "NUMBERS of any kind: no distance, no time, no rating, no price. "
                  + "Never a fact about the place that was not given to you.",
              },
            },
          },
        },
      },
    },
  };
}

async function callMistral(apiKey: string, candidates: RankCandidate[], person: RankPerson): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        /* PM 2026-12-16 log: "ranking failed ... Unterminated string in JSON
           at position ~1464" on EVERY call - the strict json_schema reply
           (order + a why row per candidate) was truncated at max_tokens 800
           mid-string, so JSON.parse always failed and Ally's fallback order
           always stood. The budget now scales with the candidate list. */
        max_tokens: Math.min(8192, 512 + candidates.length * 160),
        messages: [
          { role: "system", content: composeSystemPrompt(PICKS_WRITER_PROMPT) },
          { role: "user", content: userMessage(candidates, person) },
        ],
        response_format: { type: "json_schema", json_schema: orderSchema() },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    if (choice?.stop_reason === "refusal" || !choice?.message?.content) throw new Error("no content");
    return JSON.parse(choice.message.content);
  } finally {
    clearTimeout(timer);
  }
}

/** The model's order, made safe: ids it was never given are dropped, a
 *  repeat is ignored, and everything it left out is appended in the order
 *  code had already put them in. The result is always exactly the ids that
 *  went in, which is what stops a reply from inventing or losing a place. */
/** The model's own reason per candidate, kept only when it is usable.
 *
 *  A reason carrying a FIGURE is dropped, not repaired: the places API
 *  owns every number on the card (constitution 1), and a model that
 *  restates one has invented a fact as far as the grounding ledger is
 *  concerned. Over-long reasons are dropped too - this sits in a small
 *  card - and an id that was never a candidate is ignored. */
export function reasonsFrom(candidateIds: string[], returned: unknown): Map<string, string> {
  const allowed = new Set(candidateIds);
  const out = new Map<string, string>();
  const list = Array.isArray((returned as { why?: unknown })?.why)
    ? ((returned as { why: unknown[] }).why)
    : [];
  for (const raw of list) {
    const row = raw as { id?: unknown; because?: unknown };
    if (typeof row?.id !== "string" || typeof row?.because !== "string") continue;
    if (!allowed.has(row.id) || out.has(row.id)) continue;
    const text = row.because.trim().replace(/\s+/g, " ").replace(/[.]+$/, "");
    if (!text || text.length > 60) continue;
    if (/\d/.test(text)) continue;
    out.set(row.id, text);
  }
  return out;
}

export function applyOrder(candidateIds: string[], returned: unknown): string[] {
  const allowed = new Set(candidateIds);
  const seen = new Set<string>();
  const out: string[] = [];
  const list = Array.isArray((returned as { order?: unknown })?.order)
    ? ((returned as { order: unknown[] }).order)
    : [];
  for (const raw of list) {
    if (typeof raw !== "string" || !allowed.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  for (const id of candidateIds) if (!seen.has(id)) out.push(id);
  return out;
}

/** The ids best first. Falls back to the order it was given - the
 *  deterministic taste.fitFor ranking - whenever there is no key, too
 *  little to rank, or anything at all goes wrong. */
export async function rankPicks(
  candidates: RankCandidate[],
  person: RankPerson,
): Promise<{ order: string[]; why: Map<string, string> }> {
  const ids = candidates.map((c) => c.id);
  const apiKey = process.env.MISTRAL_API_KEY?.trim() || "";
  if (!apiKey || candidates.length < 2) return { order: ids, why: new Map() };
  try {
    const raw = await callMistral(apiKey, candidates, person);
    return { order: applyOrder(ids, raw), why: reasonsFrom(ids, raw) };
  } catch (e) {
    console.warn(
      `picks writer: ranking failed, Ally's own order stands - ${
        e instanceof Error ? `${e.name}: ${e.message}` : String(e)
      }`,
    );
    return { order: ids, why: new Map() };
  }
}
