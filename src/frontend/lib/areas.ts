/* ===========================================================================
   The city's areas — fetched at RUN TIME, never seeded into the dropdown.

   The question "which areas does the destination city have?" has a real,
   public answer: OpenStreetMap. Every area on every dropdown (Home's "near",
   Ask's "Where should Ally look?", the profile's home area, the ask-from
   map) comes from getAreas(), which asks Overpass for the city's suburbs
   and quarters and caches the answer per process. NO SEED DATA populates
   the dropdown.

   Two honest limits, both deliberate:

   - CONTINUITY AREAS. Ally has checked content (places, landmarks, helper
     people) for a handful of areas, and a person's existing home area must
     keep resolving. Those areas are merged in and WIN name collisions, so
     an id stays joinable with its content. Everything else arrives from
     the live source with its real centroid and an area-osm-<id> of its own;
     curation works for them too, because places are matched by distance
     from the area's centroid, not by a hard-coded list.

   - DEGRADATION, NOT SILENCE. If the live source is unreachable the
     process serves the last successful fetch — and, on a cold start, the
     continuity areas only — rather than showing an empty city. It is an
     availability fallback, not the data source; the next successful fetch
     replaces it.
   =========================================================================== */

import type { Area } from "./types.ts";
import { metresBetween } from "./rules.ts";
import { areas as continuityAreas, CITY_ID } from "./seed.ts";
import { cityById } from "./cities.ts";

/* ANY CITY (PM scope 2026-12-03): the registry serves whichever city the
   acting person is setting up in. One cache entry per city, one Overpass
   query per city — the bbox comes from lib/cities.ts, never from a
   constant here. Switching the active city is one call; the continuity
   areas below belong to Bengaluru alone, so on a cold start with no
   network Bengaluru degrades to its continuity areas and every other
 *  city to an empty list until the live source answers.
 *
 *  GOOGLE FALLBACK (PM, 2026-12-03): OpenStreetMap first, Google second.
 *  When every Overpass mirror fails, and a Places API key is present in
 *  the environment as GOOGLE_MAPS_SERVER_KEY, the same bbox is asked to
 *  Google's Places API instead, so a network that can't reach the free
 *  mirrors still gets a real area list. Google is a FALLBACK, never the
 *  source: no key, no Google call, and the next Overpass success replaces
 *  whatever Google returned. */

/** The city whose registry the process is serving right now. Set by the
 *  store whenever the acting person is established. */
let activeCityId = CITY_ID;
export function setActiveCity(cityId: string): void {
  activeCityId = cityById(cityId) ? cityId : CITY_ID;
}

/** The active city's bounding box, from the registry. */
function cityBbox() {
  return cityById(activeCityId)!.bbox;
}

/** The continuity areas are Bengaluru's alone. */
function continuityFor(cityId: string) {
  return cityId === CITY_ID ? continuityAreas : [];
}

/** suburb = a named locality (Koramangala, Indiranagar); quarter = a large
 *  named division of one. neighbourhood is skipped on purpose: on OSM it
 *  includes single streets and complexes, which is not "an area" to a
 *  person choosing from a dropdown. */
function overpassQuery() {
  const b = cityBbox();
  return (
    `[out:json][timeout:25];` +
    `(node["place"="suburb"](${b.south},${b.west},${b.north},${b.east});` +
    `node["place"="quarter"](${b.south},${b.west},${b.north},${b.east}););` +
    `out;`
  );
}

/** Overpass mirrors, tried in order. Public, no key, no account. */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/* PM report 2026-12-03 ("Why is it not loaded yet?" - Mumbai areas
   aren't loaded yet): Node's fetch sends NO User-Agent, and the mirrors
   that were reachable answered 429 "Please include a meaningful
   User-Agent string with your requests to avoid rate-limiting". Every
   mirror was failing for a HEADER, not the network. The mirrors'
   operators ask for a real UA so they can contact abusive clients; the
   repo URL is the honest contact point. */
export const OVERPASS_USER_AGENT = "Ally/1.0 (area lookup; https://github.com/msinha26/Ally)";

/** How long a fetched list is trusted before a background refetch is due. */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** A dropdown must not hang behind a slow mirror. */
const FETCH_TIMEOUT_MS = 9_000;

/** What the live source returns for one area. `osmId` is null when the
 *  area came from the Google fallback, whose ids are minted from the name. */
export interface RawCityArea { osmId: number | null; name: string; lat: number; lng: number; }

/** The process-wide cache, one entry per city. Survives dev hot reloads,
 *  like the store. */
const g = globalThis as unknown as {
  __allyAreasByCity?: Map<string, { at: number; list: Area[] }>;
};
const cacheMap = () => (g.__allyAreasByCity ??= new Map());

/** Tests inject a fetcher here so the merge logic is pinned without network. */
let fetcherForTests: (() => Promise<RawCityArea[] | null>) | null = null;

/* ------------------------------------------------------------------ looks -- */

/** "HSR  Layout" and "hsr layout" are the same area to a person. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The merged list as of the last hydration, for the ACTIVE city. Before
 *  the first successful fetch this is that city's continuity areas
 *  (Bengaluru's, today), so every lookup stays total. */
/* PM rule 2026-12-03 ("I am entering real customer data. There is no test
   data."): before the first successful fetch the snapshot is EMPTY, not
   the continuity areas. A seeded list presented as the city's real areas
   is test data shown as real; the honest empty state says the city's
   areas aren't loaded yet and the next render retries. The continuity
   areas still join the MERGED list after a live fetch (helper profiles
   keep resolving), and only for Bengaluru, whose areas they are. */
export function areasSnapshot(): Area[] {
  return cacheMap().get(activeCityId)?.list ?? [];
}

export function areaById(id: string): Area | undefined {
  return areasSnapshot().find((a) => a.id === id);
}

export function areaByName(name: string): Area | undefined {
  const key = nameKey(name);
  return key ? areasSnapshot().find((a) => nameKey(a.name) === key) : undefined;
}

/* ----------------------------------------------------------------- fetch -- */

/** The city's areas, at run time. Serves the cache while it is fresh;
 *  refetches otherwise; serves the stale list rather than an empty city
 *  when the source is unreachable. */
export async function getAreas(): Promise<Area[]> {
  const cache = cacheMap();
  const cached = cache.get(activeCityId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.list;

  const raw = await fetchCityAreas();
  if (raw) {
    const merged = mergeCityAreas(raw);
    cache.set(activeCityId, { at: Date.now(), list: merged });
    return merged;
  }

  /* The source unreachable: serve what the process already has, and on a
     cold start that is an honest EMPTY list (PM rule 2026-12-03: no test
     data shown as real). The failed attempt is NOT cached for six hours —
     one minute later the next render retries the live source. */
  if (!cached) {
    cache.set(activeCityId, {
      at: Date.now() - CACHE_TTL_MS + 60_000,
      list: [],
    });
  }
  return cache.get(activeCityId)!.list;
}

async function fetchCityAreas(): Promise<RawCityArea[] | null> {
  /* A test's fetcher replaces the whole live chain, so tests stay
     deterministic: no Overpass, and no Google either. */
  if (fetcherForTests) {
    try {
      return await fetcherForTests();
    } catch {
      return null;
    }
  }
  const osm = await overpassFetch();
  if (osm) return osm;
  /* OpenStreetMap first, Google second (PM, 2026-12-03). */
  return googleFetch();
}

/* --------------------------------------------------- google, as fallback -- */

/** The Places API key, read at CALL time so it can be added without a
 *  restart of the process that loaded this module. This is the repo's ONE
 *  server key, the same GOOGLE_MAPS_SERVER_KEY the integrations use
 *  (Places, Geocoding, Routes), not a new variable. Absent means the
 *  fallback simply does not exist. */
function googleApiKey(): string | undefined {
  const k = process.env.GOOGLE_MAPS_SERVER_KEY;
  return typeof k === "string" && k.trim() ? k.trim() : undefined;
}

/* One missing-key warning per process, so the dev log says it once. */
let warnedNoKey = false;

/** A place counts as an area only when Google itself calls it one of
 *  these; a cafe that matches the text query does not. */
const GOOGLE_AREA_TYPES = new Set([
  "neighborhood", "locality", "sublocality",
  "sublocality_level_1", "sublocality_level_2",
]);

/** The Google fallback: the same city bbox, asked to Places API (New)
 *  Text Search. Up to three pages, each under the same timeout as
 *  Overpass, and every result is kept only if Google typed it as a
 *  residential area kind and named it something that isn't the city
 *  itself. Returns null without a key, so nothing changes for anyone
 *  who hasn't set one. */
async function googleFetch(): Promise<RawCityArea[] | null> {
  const key = googleApiKey();
  /* PM rule 2026-12-04, verbatim: "i already said to use google API in
     case these free API fail". OpenStreetMap first, Google second - but
     a Google fallback without the key is not a fallback, and a silent
     skip looks exactly like a Google outage in the dev log. One line
     per process says which it was. */
  if (!key) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      console.warn(
        "[areas] Google fallback skipped: GOOGLE_MAPS_SERVER_KEY is not set - " +
          "the free mirrors failed and there is nothing behind them. Add the key to " +
          "src/frontend/.env.local (Places API, server-side) and restart."
      );
    }
    return null;
  }
  const city = cityById(activeCityId)!;
  const b = city.bbox;
  const out: RawCityArea[] = [];
  /* Two phrasings, because Text Search answers the WORDS, not the type
     filter: "residential areas..." matches Google's area wording best,
     and "neighbourhoods in ..." is the wider net for the same bbox. The
     second runs only when the first keeps nothing, so the normal case
     costs one call set, and a text result Google typed as a shop never
     pads the dropdown. */
  const queries = [
    `residential areas and neighbourhoods in ${city.name}`,
    `neighbourhoods and localities in ${city.name}`,
  ];
  for (const textQuery of queries) {
    let pageToken: string | undefined;
    for (let page = 0; page < 3; page++) {
      try {
        const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "places.displayName,places.location,places.types,nextPageToken",
        },
        body: JSON.stringify({
          textQuery,
          locationRestriction: {
            rectangle: {
              low: { latitude: b.south, longitude: b.west },
              high: { latitude: b.north, longitude: b.east },
            },
          },
          ...(pageToken ? { pageToken } : {}),
        }),
      });
      if (!res.ok) {
        /* The status, never the key: the fallback failing silently is
           how "areas aren't loaded yet" became undiagnosable (PM report
           2026-12-03). 403 means the key or the API, 429 the quota. */
        console.warn(`[areas] Google fallback for ${activeCityId}: http ${res.status}`);
        return null; /* 403 is the key or the API, 429 the quota: the
           second phrasing will answer the same, so it is not spent. */
      }
      const data = (await res.json()) as {
        places?: Array<{
          displayName?: { text?: string };
          location?: { latitude?: number; longitude?: number };
          types?: string[];
        }>;
        nextPageToken?: string;
      };
      for (const pl of data.places ?? []) {
        const name = pl.displayName?.text?.trim();
        const lat = pl.location?.latitude;
        const lng = pl.location?.longitude;
        if (!name || typeof lat !== "number" || typeof lng !== "number") continue;
        if (!(pl.types ?? []).some((t) => GOOGLE_AREA_TYPES.has(t))) continue;
        if (nameKey(name) === nameKey(city.name)) continue;
        out.push({ osmId: null, name, lat, lng });
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
      } catch {
        break; /* Google down too: the degradation rules below take over. */
      }
    }
    if (out.length > 0) break;
  }
  if (out.length === 0)
    console.warn(`[areas] Google fallback for ${activeCityId}: no result passed the area filter`);
  return out.length > 0 ? out : null;
}

async function overpassFetch(): Promise<RawCityArea[] | null> {
  const statuses: string[] = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(`${endpoint}?data=${encodeURIComponent(overpassQuery())}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { "User-Agent": OVERPASS_USER_AGENT },
      });
      if (!res.ok) {
        statuses.push(`${endpoint}: http ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        elements?: Array<{ id: number; lat?: number; lon?: number; tags?: { name?: string } }>;
      };
      const out: RawCityArea[] = [];
      for (const el of data.elements ?? []) {
        const name = el.tags?.name;
        if (!name || typeof el.lat !== "number" || typeof el.lon !== "number") continue;
        out.push({ osmId: el.id, name: name.trim(), lat: el.lat, lng: el.lon });
      }
      if (out.length > 0) return out;
      statuses.push(`${endpoint}: http ${res.status}`);
    } catch (e) {
      /* Mirror down or slow: the next one. */
      statuses.push(`${endpoint}: ${(e as Error).cause ?? (e as Error).name}`);
    }
  }
  /* One line on the server console, so "areas aren't loaded yet" is
     diagnosable from the dev server log instead of being a mystery. */
  console.warn(`[areas] every Overpass mirror failed for ${activeCityId}: ${statuses.join("; ")}`);
  return null;
}

/* ------------------------------------------------------------------ merge -- */

/** Continuity areas win their name, keep their id; every other area the
 *  city has arrives with its own id and its real position. */
/* PM report 2026-12-04 (screenshot: the area question offered "Abhyudoy
   Housing Society", "Composite Housing Estate", "Homewood Co-Operative
   Housing Society", "LIG Housing"): a housing complex is not an area a
   person chooses from, whatever source named it (Google Text Search types
   these as neighbourhoods; the person still sees junk). Dropped at the
   merge, never shown. Deliberately CONSERVATIVE: "layout", "colony" and
   "enclave" are real Indian area suffixes (HSR Layout, Defence Colony) and
   stay. */
const NOT_AN_AREA =
  /\bhousing (society|estate|complex)\b|\bco-?opera?tive\b|\b(lig|mig|ews)[ -]?housing\b|\bapartments?\b|\btowers?\b/i;

/** True when a name is an area a person would pick, not a building or a
    complex. Pure, so the junk filter is tested. */
export function looksLikeAnArea(name: string): boolean {
  return !NOT_AN_AREA.test(name);
}

export function mergeCityAreas(raw: RawCityArea[]): Area[] {
  const continuity = continuityFor(activeCityId);
  const seen = new Set(continuity.map((a) => nameKey(a.name)));
  const list: Area[] = [...continuity];
  for (const r of raw) {
    const key = nameKey(r.name);
    if (!key || seen.has(key) || !looksLikeAnArea(r.name)) continue;
    seen.add(key);
    list.push({
      id: r.osmId == null
        ? `area-g-${key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
        : `area-osm-${r.osmId}`,
      cityId: activeCityId,
      name: r.name,
      centroid: { lat: r.lat, lng: r.lng },
      plot: plotFor(r.lat, r.lng),
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

/** A runtime area's percentage position on the schematic map surface, from
 *  its real coordinates. Clamped, so a border node never falls off the map. */
function plotFor(lat: number, lng: number): { x: number; y: number } {
  const b = cityBbox();
  const x = ((lng - b.west) / (b.east - b.west)) * 100;
  const y = ((b.north - lat) / (b.north - b.south)) * 100;
  const clamp = (v: number) => Math.min(96, Math.max(4, Math.round(v)));
  return { x: clamp(x), y: clamp(y) };
}

/** The nearest areas to a given one, by real straight-line distance over
    the RUNTIME list. Home's "Looking for a place?" reads this: what the
    person sees near their office is the city's own areas, measured from
    the office area's centroid — never a list someone typed into the
    code. */
export function nearestAreas(areaId: string, count: number): Area[] {
  const from = areaById(areaId);
  if (!from) return [];
  return areasSnapshot()
    .filter((a) => a.id !== from.id)
    .map((a) => ({ a, m: metresBetween(from.centroid, a.centroid) }))
    .sort((x, y) => x.m - y.m)
    .slice(0, count)
    .map((x) => x.a);
}

/* ------------------------------------------------------------------ tests -- */

/** Pinned by tests/unit/areas.test.ts. Not for app code. */
export function setAreaFetcherForTests(fn: (() => Promise<RawCityArea[] | null>) | null): void {
  fetcherForTests = fn;
}

/** Pinned by tests/unit/areas.test.ts. Not for app code. */
export function resetAreasForTests(): void {
  g.__allyAreasByCity = undefined;
  activeCityId = CITY_ID;
  fetcherForTests = null;
}
