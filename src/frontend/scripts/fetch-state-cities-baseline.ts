/* ===========================================================================
   Generate lib/stateCitiesBaseline.ts — every state's cities, fetched once,
   OFFLINE, and committed.

   WHY (PM report 2026-12-07, screenshot: the city dropdown sitting on
   "Loading Goa's cities…"): "We can create list of all cities of all states
   and store it and fetch city from there rather than loading cities in real
   time from API."

   The baseline already existed but covered 10 of the 35 states the app
   offers, and Goa was not one of them — so Goa fell through to the live
   chain (Overpass, then Wikidata, then Google) and the person watched it
   spin. A list that needs three external services to answer is not
   "always", which is the word the original PM rule used.

   SOURCE: Wikidata, not Google. Cities are a different problem from
   neighbourhoods. Wikidata is a structured knowledge base of administrative
   divisions, it is free, and — the part that matters — its SPARQL answer
   carries the COORDINATES inline. Google's Autocomplete returns names and
   place ids only, so every city would cost a second Place Details call;
   Wikidata costs one query per state, total. Google is kept as the top-up
   for states Wikidata leaves thin, exactly as in the areas generator.

   THE QID TRAP, which the runtime code still has: wikidataFetch resolves a
   state by taking the FIRST wbsearchentities hit, and for "Goa" that is
   Q28018111 — not Q1171, the state. The SPARQL then returns nothing and the
   chain falls through for no visible reason. This script instead asks
   Wikidata for every instance-of state-of-India (Q12443800) or
   union-territory-of-India (Q467745) in ONE query and matches those labels
   against the app's own state list, so a wrong entity cannot be picked.

   RUN:  node --experimental-strip-types src/frontend/scripts/fetch-state-cities-baseline.ts
         --google   also top up thin states from Google (BILLED)
   =========================================================================== */

import { writeFileSync } from "node:fs";
import { MOVE_FROM_STATES } from "../lib/onboarding.ts";
import { OVERPASS_USER_AGENT } from "../lib/areas.ts";

type Row = readonly [string, number, number];

const UA = { "User-Agent": OVERPASS_USER_AGENT };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wikidata labels that differ from the name the app uses. */
const LABEL_ALIAS: Record<string, string> = {
  Delhi: "National Capital Territory of Delhi",
};

/** Below this a state is "thin" and worth a Google top-up. */
const MIN_PER_STATE = 12;

async function sparql(query: string): Promise<any | null> {
  try {
    const res = await fetch(
      `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}&format=json`,
      { signal: AbortSignal.timeout(90_000), headers: { ...UA, Accept: "application/sparql-results+json" } },
    );
    if (!res.ok) return null;
    if (!/json/i.test(res.headers.get("content-type") ?? "")) return null;
    return await res.json();
  } catch { return null; }
}

/** Every current Indian state and union territory, with its Q-id. Asked for
    once, so no per-state search can resolve to the wrong entity. */
async function stateQids(): Promise<Map<string, string>> {
  const d = await sparql(
    `SELECT ?s ?sLabel WHERE {` +
    ` { ?s wdt:P31 wd:Q12443800 } UNION { ?s wdt:P31 wd:Q467745 }` +
    ` SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`,
  );
  const byLabel = new Map<string, string>();
  for (const b of d?.results?.bindings ?? []) {
    byLabel.set(b.sLabel.value, b.s.value.split("/").pop()!);
  }
  const out = new Map<string, string>();
  for (const state of MOVE_FROM_STATES) {
    const qid = byLabel.get(LABEL_ALIAS[state] ?? state);
    if (qid) out.set(state, qid);
  }
  return out;
}

/** The state's cities and towns, names and positions, in one query. */
async function citiesFor(qid: string): Promise<Row[]> {
  const d = await sparql(
    `SELECT ?cityLabel ?coord WHERE {` +
    ` VALUES ?state { wd:${qid} }` +
    ` { ?city wdt:P31/wdt:P279* wd:Q515 } UNION { ?city wdt:P31/wdt:P279* wd:Q3957 }` +
    ` ?city wdt:P131* ?state .` +
    ` ?city wdt:P625 ?coord .` +
    ` SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 500`,
  );
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const b of d?.results?.bindings ?? []) {
    const name = b.cityLabel?.value?.trim();
    const m = /^Point\(([-\d.]+) ([-\d.]+)\)$/.exec(b.coord?.value ?? "");
    if (!name || !m) continue;
    /* A label Wikidata could not resolve comes back as the bare Q-id. */
    if (/^Q\d+$/.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([name, Number(Number(m[2]).toFixed(4)), Number(Number(m[1]).toFixed(4))]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

/* ----------------------------------------------- google, for thin states -- */

const GOOGLE_KEY = process.env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? "";
const PREFIXES = "abcdefghijklmnopqrstuvwxyz".split("");
let googleCalls = 0;

async function googleJson(url: string, body?: unknown, fieldMask?: string): Promise<any | null> {
  googleCalls++;
  try {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "X-Goog-Api-Key": GOOGLE_KEY,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(fieldMask ? { "X-Goog-FieldMask": fieldMask } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

/** Cities Google will name for a state. Costs two requests per city, which
    is why it only runs where Wikidata came up short. */
async function googleCitiesFor(state: string): Promise<Row[]> {
  const byPlaceId = new Map<string, string>();
  for (const input of PREFIXES) {
    const d = await googleJson("https://places.googleapis.com/v1/places:autocomplete", {
      input: `${input} ${state}`,
      includedPrimaryTypes: ["locality"],
      includedRegionCodes: ["in"],
    });
    for (const s of d?.suggestions ?? []) {
      const p = s.placePrediction;
      if (p?.placeId && p?.structuredFormat?.mainText?.text) {
        byPlaceId.set(p.placeId, p.structuredFormat.mainText.text);
      }
    }
  }
  const out: Row[] = [];
  for (const [placeId, name] of byPlaceId) {
    const d = await googleJson(
      `https://places.googleapis.com/v1/places/${placeId}`, undefined,
      "location,addressComponents",
    );
    const lat = d?.location?.latitude;
    const lng = d?.location?.longitude;
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    /* The state is re-checked from the place itself: the autocomplete hint
       is a bias Google treats loosely, and a "Patna" in the wrong state
       would quietly land in the wrong list. */
    const admin = (d.addressComponents ?? []).find((c: any) =>
      (c.types ?? []).includes("administrative_area_level_1"));
    if (!admin || (admin.longText !== state && admin.longText !== LABEL_ALIAS[state])) continue;
    out.push([name, Number(lat.toFixed(4)), Number(lng.toFixed(4))]);
  }
  return out;
}

/* ------------------------------------------------------------------- run -- */

const useGoogle = process.argv.includes("--google");
const result: Record<string, Row[]> = {};

const qids = await stateQids();
console.log(`resolved ${qids.size}/${MOVE_FROM_STATES.length} state Q-ids from Wikidata\n`);

for (const state of MOVE_FROM_STATES) {
  const qid = qids.get(state);
  process.stdout.write(`${state.padEnd(42)}`);
  if (!qid) { console.log("no Q-id"); result[state] = []; continue; }
  let rows = await citiesFor(qid);
  if (rows.length === 0) {
    /* One retry: the SPARQL endpoint answers HTML when it is busy. */
    await sleep(4_000);
    rows = await citiesFor(qid);
  }
  result[state] = rows;
  console.log(`${qid.padEnd(10)} ${rows.length}`);
  await sleep(1_500);
}

if (useGoogle && GOOGLE_KEY) {
  const thin = MOVE_FROM_STATES.filter((s) => result[s].length < MIN_PER_STATE);
  console.log(`\n--- google top-up: ${thin.length} state(s) under ${MIN_PER_STATE}`);
  for (const state of thin) {
    process.stdout.write(`${state.padEnd(42)}`);
    const before = result[state].length;
    const have = new Set(result[state].map((r) => r[0].toLowerCase()));
    for (const row of await googleCitiesFor(state)) {
      if (have.has(row[0].toLowerCase())) continue;
      have.add(row[0].toLowerCase());
      result[state].push(row);
    }
    result[state].sort((a, b) => a[0].localeCompare(b[0]));
    console.log(`${before} -> ${result[state].length}  (${googleCalls} calls so far)`);
  }
  console.log(`google requests used: ${googleCalls}`);
}

const total = Object.values(result).reduce((n, r) => n + r.length, 0);
const filled = Object.values(result).filter((r) => r.length > 0).length;

const header = `/* GENERATED by scripts/fetch-state-cities-baseline.ts — do not edit by hand.
 *
 * The state's cities, bundled — the last resort that is ALWAYS there.
 *
 * PM report 2026-12-07 (screenshot: the dropdown stuck on "Loading Goa's
 * cities…"): "We can create list of all cities of all states and store it and
 * fetch city from there rather than loading cities in real time from API."
 * The hand-written baseline this replaces covered 10 of the ${MOVE_FROM_STATES.length} states the app
 * offers, and Goa was not one of them.
 *
 * Source: Wikidata (free, structured, and its answer carries coordinates
 * inline, so a city costs one query per STATE rather than two requests per
 * city), topped up from Google Places Autocomplete for states Wikidata left
 * thin. Every row is real data for a real place — reference data, not the
 * seeded demo data the 2026-12-03 rule banned.
 *
 * It is a FLOOR, never a ceiling: when a live source answers, its longer
 * list wins and this only fills the gap.
 *
 * ${filled}/${MOVE_FROM_STATES.length} states, ${total} cities. Fetched ${new Date().toISOString().slice(0, 10)}.
 */

type BaselineRow = readonly [string, number, number];

export const BASELINE_STATE_CITIES: Readonly<Record<string, readonly BaselineRow[]>> = `;

writeFileSync(
  new URL("../lib/stateCitiesBaseline.ts", import.meta.url),
  header + JSON.stringify(result, null, 2) + ";\n",
);

console.log(`\n${filled}/${MOVE_FROM_STATES.length} states, ${total} cities -> lib/stateCitiesBaseline.ts`);
const thin = MOVE_FROM_STATES.filter((s) => result[s].length < MIN_PER_STATE);
if (thin.length) console.log(`under ${MIN_PER_STATE}: ${thin.map((s) => `${s} (${result[s].length})`).join(", ")}`);
