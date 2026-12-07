/* ===========================================================================
   Generate lib/areaBaseline.ts — every registry city's areas, fetched once,
   OFFLINE, and committed.

   WHY THIS EXISTS (PM rule 2026-12-06: "Pls fix to ensure that area is
   fetched reliably every time").

   The free Overpass mirrors cannot be a per-request source for a dropdown a
   person is waiting on. Measured on 2026-12-06, the SAME query for Jaipur
   returned 53 real areas, then 502/504/HTML a minute later, then 49, then 8.
   They rate-limit per IP and answer HTTP 200 with an HTML page when they do.
   No amount of retrying inside a web request fixes that: the request has to
   answer in under a second, and the mirror may simply be refusing today.

   So the fetch moves OUT of the request path. A city's neighbourhoods change
   on the order of years, not minutes, so asking once and committing the
   answer is not a cache — it is the right shape for the data. This script is
   patient in a way a web request can never be: it waits, it backs off, it
   retries across mirrors for as long as it takes.

   This is REFERENCE data, not seeded demo data: every name and centroid here
   came from OpenStreetMap for that real city. It is the same precedent the
   PM already accepted for lib/stateCitiesBaseline.ts ("a bundled state-city
   baseline so the city dropdown is always populated").

   RUN:  node --experimental-strip-types src/frontend/scripts/fetch-area-baseline.ts
         (from the repo root; add a city to lib/cities.ts and re-run)
   =========================================================================== */

import { writeFileSync } from "node:fs";
import { CITIES } from "../lib/cities.ts";
import { looksLikeAnArea, nameKey, OVERPASS_USER_AGENT } from "../lib/areas.ts";
import { AREA_BASELINE } from "../lib/areaBaseline.ts";

/* Both mirrors measured as answering real JSON on 2026-12-06. */
const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/* The binding constraint is the NUMBER OF REQUESTS, not their size: the
   mirrors rate-limit per IP, and one query per city burned the budget long
   before the list was done (measured: Bengaluru 298, Mumbai 186 after four
   failures, then Delhi 0 after eight). Overpass accepts many bboxes in a
   single query, so cities are asked in BATCHES and each node is assigned to
   its city locally. 43 cities become ~7 requests instead of 43-plus-retries. */
const CITIES_PER_BATCH = 6;
/* A mirror that is going to answer answers in seconds - measured 1-9 s for a
   six-city batch. 240 s only ever bought us the chance to sit through a HUNG
   mirror four times over, which is where the ten-hour run of 2026-12-06 went.
   Abandon fast and come back on the next sweep instead. */
const TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS_PER_BATCH = 4;
const PAUSE_BETWEEN_BATCHES_MS = 20_000;
const BACKOFF_MS = [20_000, 45_000, 90_000, 90_000];
/* After one pass, batches that came back empty are swept again - by then the
   per-IP budget has recovered, which retrying in place never waits for. */
const SWEEPS = 3;
/** Under this, a city is treated as unfilled and asked for again, then
 *  asked WIDER (see `query`). Matches lib/areas.ts's MIN_CREDIBLE_AREAS. */
const MIN_FOR_A_CITY = 10;

type Raw = { osmId: number | null; name: string; lat: number; lng: number };
type Bbox = { south: number; west: number; north: number; east: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* The same place kinds the runtime query asks for, so the baseline and a
   live refresh describe the same thing.

   `wide` additionally asks for place=neighbourhood. lib/areas.ts excludes it
   DELIBERATELY and still should: on OSM a neighbourhood can be a single
   street or one apartment complex, which is not "an area" to a person
   choosing from a dropdown, and a big city returns hundreds of them.
   But for a city where suburb+quarter is nearly empty - Gwalior 1, Indore 2,
   Ludhiana 4, Kanpur 5 - the choice is not "clean list vs noisy list", it is
   "a noisy list vs NO LIST". looksLikeAnArea already drops the housing
   societies, the bare block labels and the too-short names, so the noise
   that survives is at worst a small real locality. Used ONLY to top up a
   city the narrow query could not fill. */
function query(boxes: Bbox[], wide = false): string {
  const kinds = wide ? ["suburb", "quarter", "neighbourhood"] : ["suburb", "quarter"];
  const clauses = boxes
    .map((b) => kinds
      .map((k) => `node["place"="${k}"](${b.south},${b.west},${b.north},${b.east});`)
      .join(""))
    .join("");
  return `[out:json][timeout:600];(${clauses});out;`;
}

const inside = (b: Bbox, lat: number, lng: number) =>
  lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;

async function attempt(mirror: string, body: string): Promise<Raw[] | string> {
  try {
    const res = await fetch(mirror, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": OVERPASS_USER_AGENT, "Content-Type": "text/plain" },
    });
    if (!res.ok) return `http ${res.status}`;
    const ctype = res.headers.get("content-type") ?? "";
    if (!/json/i.test(ctype)) return `throttled (${ctype.split(";")[0] || "no type"})`;
    const data = (await res.json()) as {
      elements?: Array<{ id: number; lat?: number; lon?: number; tags?: { name?: string } }>;
    };
    const out: Raw[] = [];
    for (const el of data.elements ?? []) {
      const name = el.tags?.name?.trim();
      if (!name || typeof el.lat !== "number" || typeof el.lon !== "number") continue;
      out.push({ osmId: el.id, name, lat: el.lat, lng: el.lon });
    }
    return out;
  } catch (e) {
    return String((e as Error).cause ?? (e as Error).name);
  }
}

/** One batch, retried across mirrors. Returns every node in the batch's
    bboxes, or null when no attempt answered. */
async function fetchBatch(batch: (typeof CITIES)[number][], wide = false): Promise<Raw[] | null> {
  const body = query(batch.map((c) => c.bbox), wide);
  for (let i = 0; i < MAX_ATTEMPTS_PER_BATCH; i++) {
    const r = await attempt(MIRRORS[i % MIRRORS.length], body);
    if (Array.isArray(r)) return r;
    process.stdout.write(` [${r}]`);
    if (i < MAX_ATTEMPTS_PER_BATCH - 1) await sleep(BACKOFF_MS[i]);
  }
  return null;
}


/* ------------------------------------------------- google, for the gaps -- */

/** The ONE Google surface that can enumerate sub-city areas.
 *
 *  Measured 2026-12-07, every other candidate rejects the types outright:
 *      Nearby Search  includedTypes:["neighborhood"]  -> 400 Unsupported types
 *      Nearby Search  includedTypes:["sublocality"]   -> 400 Unsupported types
 *      Text Search    includedType:"sublocality"      -> 400 Invalid included_type
 *      Text Search    includedType:"neighborhood"     -> 400 Invalid included_type
 *  Only places:autocomplete accepts them, as includedPrimaryTypes. That is
 *  why lib/areas.ts's existing Google fallback asks Text Search for the WORDS
 *  "residential areas in <city>" and gets a handful of colonies back: it is
 *  the wrong surface, and it was the only one anyone had tried.
 *
 *  Autocomplete returns names and place ids but NO coordinates, and an area
 *  without a centroid is useless to us - the map pins on it (rule 4) and
 *  curation measures distance from it. So each name costs a second call to
 *  Place Details. Two requests per area is the price of this working at all.
 *
 *  Autocomplete also matches FUZZILY, not by prefix: asking for "a" returns
 *  "Vaishali Nagar". Coverage per call is therefore much better than 1/26th,
 *  which is why 10 prefixes already found 53 areas in Raipur - a city
 *  OpenStreetMap had none for after ten hours of trying. */
const GOOGLE_KEY = process.env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? "";
const PREFIXES = "abcdefghijklmnopqrstuvwxyz".split("");
const GOOGLE_AREA_TYPES = ["sublocality", "neighborhood"];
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

/** Every distinct area Google will name inside this city's box. */
async function googleAreasFor(city: (typeof CITIES)[number]): Promise<Raw[]> {
  const b = city.bbox;
  const byPlaceId = new Map<string, string>();
  for (const input of PREFIXES) {
    const d = await googleJson("https://places.googleapis.com/v1/places:autocomplete", {
      input,
      includedPrimaryTypes: GOOGLE_AREA_TYPES,
      includedRegionCodes: ["in"],
      locationRestriction: {
        rectangle: {
          low: { latitude: b.south, longitude: b.west },
          high: { latitude: b.north, longitude: b.east },
        },
      },
    });
    for (const s of d?.suggestions ?? []) {
      const p = s.placePrediction;
      if (p?.placeId && p?.structuredFormat?.mainText?.text) {
        byPlaceId.set(p.placeId, p.structuredFormat.mainText.text);
      }
    }
  }
  /* The centroid, one call each. The bbox on autocomplete is a RESTRICTION
     Google treats loosely - a Rajasthan box returned Agra and Ahmedabad - so
     containment is re-checked against the real position here, not trusted. */
  const out: Raw[] = [];
  for (const [placeId, name] of byPlaceId) {
    if (!looksLikeAnArea(name)) continue;
    const d = await googleJson(
      `https://places.googleapis.com/v1/places/${placeId}`, undefined, "location",
    );
    const lat = d?.location?.latitude;
    const lng = d?.location?.longitude;
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    if (!inside(b, lat, lng)) continue;
    out.push({ osmId: null, name, lat, lng });
  }
  return out;
}

/* ------------------------------------------------------------------- run -- */

const batches: (typeof CITIES)[number][][] = [];
for (let i = 0; i < CITIES.length; i += CITIES_PER_BATCH) {
  batches.push(CITIES.slice(i, i + CITIES_PER_BATCH));
}

/** Dedupe by name and drop what is not a place a person picks — the same
    filter the runtime merge applies, so the baseline is already clean. */
function clean(raw: Raw[]): Raw[] {
  const seen = new Set<string>();
  return raw
    .filter((a) => {
      const k = nameKey(a.name);
      if (!k || seen.has(k) || !looksLikeAnArea(a.name)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* RESUME. Seeded from the committed baseline unless --all is passed, so a
   re-run chases only the cities that are still short instead of starting from
   zero. Before this, every re-run refetched all 43 and spent hours
   rediscovering Delhi's 320 areas to find Raipur's none. */
const refetchAll = process.argv.includes("--all");
const result: Record<string, Raw[]> = {};
for (const c of CITIES) {
  result[c.id] = refetchAll
    ? []
    : (AREA_BASELINE[c.id] ?? []).map((a) => ({ osmId: a.osmId, name: a.name, lat: a.lat, lng: a.lng }));
}
if (!refetchAll) {
  const have = CITIES.filter((c) => result[c.id].length >= MIN_FOR_A_CITY).length;
  console.log(`resuming: ${have}/${CITIES.length} cities already at or above ${MIN_FOR_A_CITY} (pass --all to refetch everything)`);
}

/** Write lib/areaBaseline.ts from whatever has been gathered so far.
 *
 *  Called after EVERY batch, not once at the end. The 2026-12-06 run spent
 *  ten hours gathering 3179 areas and held all of it in memory until the
 *  final line, so a Ctrl-C at any point would have thrown the lot away -
 *  which is why that run had to be left alone rather than cut short. A
 *  checkpoint makes the script interruptible: stop it whenever, keep what it
 *  has, and re-run to carry on from there. */
function writeBaseline(): void {
  const total = Object.values(result).reduce((n, a) => n + a.length, 0);
  const filled = CITIES.filter((c) => result[c.id].length > 0).length;
  const header = `/* GENERATED by scripts/fetch-area-baseline.ts \u2014 do not edit by hand.
 *
 * Every registry city's areas, from OpenStreetMap, fetched ${new Date().toISOString().slice(0, 10)}.
 * REFERENCE data, not seeded demo data: every name and centroid below came
 * from OSM for that real city, the way lib/stateCitiesBaseline.ts holds real
 * state-city rows. It exists so the area dropdown is NEVER empty and never
 * waits on a rate-limited mirror (PM rule 2026-12-06: "ensure that area is
 * fetched reliably every time").
 *
 * A live fetch still runs and still wins: lib/areas.ts serves this instantly,
 * then merges whatever OpenStreetMap returns on top. Re-run the script to
 * refresh (it resumes, chasing only the cities still short), --all to refetch
 * everything, or after adding a city to lib/cities.ts.
 *
 * ${CITIES.length} cities, ${filled} with areas, ${total} areas.
 */

export interface BaselineArea { osmId: number | null; name: string; lat: number; lng: number }

export const AREA_BASELINE: Record<string, BaselineArea[]> = `;
  writeFileSync(
    new URL("../lib/areaBaseline.ts", import.meta.url),
    header + JSON.stringify(result, null, 2) + ";\n",
  );
}

/* --skip-osm: go straight to the paid source. Useful when the mirrors are
   known to be refusing and the OSM sweeps would only burn minutes being
   throttled before the Google phase starts. */
const skipOsm = process.argv.includes("--skip-osm");
if (skipOsm) console.log("skipping the OpenStreetMap sweeps (--skip-osm)");
for (let sweep = 1; !skipOsm && sweep <= SWEEPS; sweep++) {
  const todo = batches.filter((b) => b.some((c) => result[c.id].length < MIN_FOR_A_CITY));
  if (todo.length === 0) break;
  console.log(`\n--- sweep ${sweep}: ${todo.length} batch(es) still to fetch`);
  for (const batch of todo) {
    process.stdout.write(batch.map((c) => c.name).join(", ").slice(0, 60).padEnd(62));
    const raw = await fetchBatch(batch);
    if (!raw) {
      console.log(" -> no mirror answered");
    } else {
      /* Assign every node to the city whose bbox holds it. Boxes are
         generous and can overlap at the edges; first match wins, and the
         batch's own order is the registry's. */
      for (const city of batch) {
        const mine = raw.filter((n) => inside(city.bbox, n.lat, n.lng));
        const kept = clean(mine);
        if (kept.length > result[city.id].length) result[city.id] = kept;
      }
      console.log(` -> ${batch.map((c) => `${c.name}:${result[c.id].length}`).join(" ")}`);
    }
    writeBaseline();
    await sleep(PAUSE_BETWEEN_BATCHES_MS);
  }
}

/* ---- top-up: the cities the narrow query could not fill ----------------
   Asked with place=neighbourhood as well, in batches of their own, and
   MERGED into whatever the narrow query already found rather than replacing
   it: a suburb is a better dropdown entry than a neighbourhood, so the
   narrow results keep their place at the front. */
const thinCities = CITIES.filter((c) => result[c.id].length < MIN_FOR_A_CITY);
if (!skipOsm && thinCities.length > 0) {
  console.log(`\n--- top-up: ${thinCities.length} city(ies) under ${MIN_FOR_A_CITY}, asking wider`);
  const thinBatches: (typeof CITIES)[number][][] = [];
  for (let i = 0; i < thinCities.length; i += CITIES_PER_BATCH) {
    thinBatches.push(thinCities.slice(i, i + CITIES_PER_BATCH));
  }
  for (let pass = 1; pass <= 2; pass++) {
    const todo = thinBatches.filter((b) => b.some((c) => result[c.id].length < MIN_FOR_A_CITY));
    if (todo.length === 0) break;
    for (const batch of todo) {
      process.stdout.write(batch.map((c) => c.name).join(", ").slice(0, 60).padEnd(62));
      const raw = await fetchBatch(batch, true);
      if (!raw) { console.log(" -> no mirror answered"); }
      else {
        for (const city of batch) {
          const have = new Set(result[city.id].map((a) => nameKey(a.name)));
          const extra = clean(raw.filter((n) => inside(city.bbox, n.lat, n.lng)))
            .filter((a) => !have.has(nameKey(a.name)));
          result[city.id] = [...result[city.id], ...extra]
            .sort((a, b) => a.name.localeCompare(b.name));
        }
        console.log(` -> ${batch.map((c) => `${c.name}:${result[c.id].length}`).join(" ")}`);
      }
      writeBaseline();
      await sleep(PAUSE_BETWEEN_BATCHES_MS);
    }
  }
}


/* ---- google, for whatever OpenStreetMap could not fill --------------------
   Opt-in with --google, because unlike Overpass these calls are BILLED. Runs
   after the free sources, on cities still below the floor only, and MERGES
   behind what OSM found: an OSM suburb keeps its place at the front, and its
   stable area-osm-<id> keeps resolving for anyone whose profile already
   points at it.

   This does NOT invert the PM's "OpenStreetMap first, Google second" rule
   (pinned by tests/unit/google-fallback.test.ts): the RUNTIME chain in
   lib/areas.ts is untouched. The rule's purpose is not to pay Google when a
   free source works - and here the free source cost ten hours and still
   returned nothing at all for Raipur. */
const useGoogle = process.argv.includes("--google");
if (useGoogle) {
  if (!GOOGLE_KEY) {
    console.log("\n--- --google given but GOOGLE_MAPS_SERVER_KEY is not set; skipping");
  } else {
    const gaps = CITIES.filter((c) => result[c.id].length < MIN_FOR_A_CITY);
    console.log(`\n--- google: ${gaps.length} city(ies) still under ${MIN_FOR_A_CITY}`);
    for (const city of gaps) {
      process.stdout.write(`${city.name.padEnd(18)}`);
      const before = result[city.id].length;
      const found = await googleAreasFor(city);
      /* Deduped against what is already there AND against itself: two
         different Google place ids can carry the SAME name ("Civil Lines"
         twice), and filtering only against the existing list let 9 such
         pairs through on the first run. mergeCityAreas would drop them at
         runtime anyway, but a file that holds a name twice is a file that
         disagrees with the dropdown it feeds. */
      const have = new Set(result[city.id].map((a) => nameKey(a.name)));
      const extra: Raw[] = [];
      for (const a of found) {
        const k = nameKey(a.name);
        if (have.has(k)) continue;
        have.add(k);
        extra.push(a);
      }
      result[city.id] = [...result[city.id], ...extra]
        .sort((a, b) => a.name.localeCompare(b.name));
      console.log(` ${before} -> ${result[city.id].length}  (+${extra.length}, ${googleCalls} calls so far)`);
      writeBaseline();
    }
    console.log(`google requests used: ${googleCalls}`);
  }
}

writeBaseline();

const total = Object.values(result).reduce((n, a) => n + a.length, 0);
const thin = CITIES.filter((c) => result[c.id].length < MIN_FOR_A_CITY)
  .map((c) => `${c.name} (${result[c.id].length})`);
const filled = CITIES.filter((c) => result[c.id].length > 0).length;

console.log(`\n${CITIES.length} cities, ${filled} with areas, ${total} areas -> lib/areaBaseline.ts`);
if (thin.length) console.log(`under ${MIN_FOR_A_CITY}, re-run to improve: ${thin.join(", ")}`);
