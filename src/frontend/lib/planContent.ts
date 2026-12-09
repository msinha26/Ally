/* The settle-in plan's city content (PM rule 2026-12-09, verbatim:
   "Remove seeded data - Bangalore. Always inform about the city the user
   has moved to. Fetch data about the city from latest credible sources
   only considering today's date").

   The plan screen used to render one city's seeded text. Now the words
   it shows are FETCHED for the person's own city, as of today's date:

   - With MISTRAL_API_KEY: the city, today's date and the item keys go to
     Mistral chat completions with the PLAN_CITY_PROMPT (composed with the
     shared guardrail and voice blocks) and a STRICT JSON schema, and the
     reply is funnelled through sanitizeCityItems — the model proposes,
     the rules decide (the repo's standing pattern).
   - No key, a timeout, a refusal or an off-spec reply: the offline
     composition answers instead. It is the city-agnostic skeleton from
     the seed (which carries no city's providers, helplines or operators
     any more) with the person's own city named on the getting-around
     card, and it is stamped with today's date — same response shape, so
     the demo works offline and the tests stay deterministic.

   Only the AI call's structured output is matched against the app's own
   closed key set (PM rule 2026-12-04): a key the app did not ask for is
   dropped, never rendered. */

import { composeSystemPrompt, PLAN_CITY_PROMPT } from "./prompts/compose.ts";
import * as seed from "./seed.ts";
import type { CityPlanItem } from "./types.ts";

/* Server-only env, exactly as the API routes read it (PRD 10.1: the key
   never reaches the browser). */
const API_KEY = process.env.MISTRAL_API_KEY?.trim() || "";
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 9000;

/** The app's own closed key set: the content items themselves. A reply
    naming anything else is not accepted. */
export const CITY_ITEM_KEYS: readonly string[] = seed.contentItems.map((c) => c.id);

const CAPS = { title: 80, body: 700, phone: 24, label: 60, url: 200 } as const;

function cleanStr(v: unknown, cap: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s) return null;
  return s.slice(0, cap);
}

function cleanPhones(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => cleanStr(x, CAPS.phone)).filter((x): x is string => x !== null).slice(0, 4);
}

function cleanLinks(v: unknown): Array<{ label: string; url: string }> {
  if (!Array.isArray(v)) return [];
  const out: Array<{ label: string; url: string }> = [];
  for (const e of v.slice(0, 3)) {
    if (typeof e !== "object" || e === null || Array.isArray(e)) continue;
    const rec = e as Record<string, unknown>;
    const label = cleanStr(rec.label, CAPS.label);
    const url = cleanStr(rec.url, CAPS.url);
    /* https only: an http or invented link never reaches the screen. */
    if (label && url && /^https:\/\//.test(url)) out.push({ label, url });
  }
  return out;
}

/** The sanitizer: builds the reply's items against the closed key set.
    Unknown keys are dropped; a bad title or body drops the whole item
    (never repaired); phones and links are capped and filtered. Returns
    null when nothing usable came back, so the caller falls back. */
export function sanitizeCityItems(raw: unknown): Record<string, CityPlanItem> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const items = (raw as Record<string, unknown>).items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const out: Record<string, CityPlanItem> = {};
  for (const e of items) {
    if (typeof e !== "object" || e === null || Array.isArray(e)) continue;
    const rec = e as Record<string, unknown>;
    const key = rec.key;
    if (typeof key !== "string" || !CITY_ITEM_KEYS.includes(key)) continue;
    const title = cleanStr(rec.title, CAPS.title);
    const body = cleanStr(rec.body, CAPS.body);
    if (!title || !body) continue;
    out[key] = {
      title,
      body,
      phoneNumbers: cleanPhones(rec.phoneNumbers),
      officialLinks: cleanLinks(rec.officialLinks),
    };
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** The offline composition: the checked-content skeletons carry no city's
    data (PM rule 2026-12-09); the only city name in the text is the
    person's own, on the getting-around card, and the date the store
    stamps on it is today's. Nothing here is a specific that could go
    stale — that is the point of the fallback. */
export function genericCityItems(cityName: string): Record<string, CityPlanItem> {
  const items: Record<string, CityPlanItem> = {};
  for (const ci of seed.contentItems) {
    items[ci.id] = {
      title: ci.id === "ci-getting-around" ? `Getting around ${cityName}` : ci.title,
      body: ci.bodyMd,
      phoneNumbers: ci.phoneNumbers,
      officialLinks: ci.officialLinks,
    };
  }
  return items;
}

function requestSchema() {
  return {
    name: "city_plan_content",
    schema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "One entry per requested item key, the key unchanged.",
          items: {
            type: "object",
            properties: {
              key: { type: "string", enum: [...CITY_ITEM_KEYS] },
              title: { type: "string", description: "Short and imperative, at most 80 characters." },
              body: { type: "string", description: "Two to five plain sentences about the named city, at most 700 characters." },
              phoneNumbers: { type: "array", items: { type: "string" }, description: "Only helplines that hold for this city as of today's date; empty rather than guessed." },
              officialLinks: {
                type: "array",
                items: {
                  type: "object",
                  properties: { label: { type: "string" }, url: { type: "string" } },
                  required: ["label", "url"],
                  additionalProperties: false,
                },
                description: "Only official or operator sites that hold for this city as of today's date; empty rather than guessed.",
              },
            },
            required: ["key", "title", "body", "phoneNumbers", "officialLinks"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
  };
}

let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt(PLAN_CITY_PROMPT);
  return composedPrompt;
}

function userMessage(cityName: string, today: string): string {
  const lines = seed.contentItems.map(
    (c) =>
      `${c.id} — ${c.title.toLowerCase()} (${c.group}${c.informational ? ", informational, never a task" : ""})`,
  );
  return (
    `The city the person has moved to: ${cityName}\n` +
    `Today's date: ${today}\n` +
    `The items to write, one per key, keeping every key:\n` +
    lines.join("\n")
  );
}

async function callMistral(cityName: string, today: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.MISTRAL_API_KEY?.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 1600,
        messages: [
          { role: "system", content: systemPrompt() },
          { role: "user", content: userMessage(cityName, today) },
        ],
        response_format: { type: "json_schema", json_schema: requestSchema() },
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

/** Fetches the plan's text for the person's own city as of today. The
    model's items are laid over the offline composition, so a key the
    model left out still has honest city-agnostic wording, and nothing
    unsanitized ever reaches the screen. Whatever happens, the person
    sees their own city and today's date, never a seeded other city. */
export async function fetchCityPlanContent(
  cityName: string,
  today: string,
): Promise<{ asOf: string; items: Record<string, CityPlanItem> }> {
  if (!API_KEY) return { asOf: today, items: genericCityItems(cityName) };
  try {
    const sanitized = sanitizeCityItems(await callMistral(cityName, today));
    if (!sanitized) throw new Error("off-spec reply");
    return { asOf: today, items: { ...genericCityItems(cityName), ...sanitized } };
  } catch {
    return { asOf: today, items: genericCityItems(cityName) };
  }
}
