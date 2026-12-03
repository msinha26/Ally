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

/** The city Ally is curating for today. Account-level, per the PRD. */
const DESTINATION_CITY = { id: CITY_ID, name: "Bengaluru" };

/** The city's bounding box: everything a person would call "in Bengaluru"
 *  sits inside it (Whitefield 77.75 east, Yelahanka 13.10 north, Electronic
 *  City 12.85 south, Rajajinagar 77.55 west — with room to spare). */
const CITY_BBOX = { south: 12.72, west: 77.30, north: 13.20, east: 77.88 };

/** suburb = a named locality (Koramangala, Indiranagar); quarter = a large
 *  named division of one. neighbourhood is skipped on purpose: on OSM it
 *  includes single streets and complexes, which is not "an area" to a
 *  person choosing from a dropdown. */
const OVERPASS_QUERY =
  `[out:json][timeout:25];` +
  `(node["place"="suburb"](${CITY_BBOX.south},${CITY_BBOX.west},${CITY_BBOX.north},${CITY_BBOX.east});` +
  `node["place"="quarter"](${CITY_BBOX.south},${CITY_BBOX.west},${CITY_BBOX.north},${CITY_BBOX.east}););` +
  `out;`;

/** Overpass mirrors, tried in order. Public, no key, no account. */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** How long a fetched list is trusted before a background refetch is due. */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** A dropdown must not hang behind a slow mirror. */
const FETCH_TIMEOUT_MS = 9_000;

/** What the live source returns for one area. */
export interface RawCityArea { osmId: number; name: string; lat: number; lng: number; }

/** The process-wide cache. Survives dev hot reloads, like the store. */
const g = globalThis as unknown as { __allyAreas?: { at: number; list: Area[] } };

/** Tests inject a fetcher here so the merge logic is pinned without network. */
let fetcherForTests: (() => Promise<RawCityArea[] | null>) | null = null;

/* ------------------------------------------------------------------ looks -- */

/** "HSR  Layout" and "hsr layout" are the same area to a person. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The merged list as of the last hydration. Before the first successful
 *  fetch this is the continuity areas, so every lookup stays total. */
export function areasSnapshot(): Area[] {
  return g.__allyAreas?.list ?? continuityAreas;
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
  const cached = g.__allyAreas;
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.list;

  const raw = await fetchCityAreas();
  if (raw) {
    const merged = mergeCityAreas(raw);
    g.__allyAreas = { at: Date.now(), list: merged };
    return merged;
  }

  /* The source unreachable: serve what the process already has, and on a
     cold start that is the continuity areas, so the app stays usable
     rather than empty. The failed attempt is NOT cached for six hours —
     one minute later the next render retries the live source. */
  if (!cached) {
    g.__allyAreas = { at: Date.now() - CACHE_TTL_MS + 60_000, list: [...continuityAreas] };
  }
  return g.__allyAreas!.list;
}

async function fetchCityAreas(): Promise<RawCityArea[] | null> {
  const doFetch = fetcherForTests ?? overpassFetch;
  try {
    return await doFetch();
  } catch {
    return null;
  }
}

async function overpassFetch(): Promise<RawCityArea[] | null> {
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(`${endpoint}?data=${encodeURIComponent(OVERPASS_QUERY)}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) continue;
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
    } catch {
      /* Mirror down or slow: the next one. */
    }
  }
  return null;
}

/* ------------------------------------------------------------------ merge -- */

/** Continuity areas win their name, keep their id; every other area the
 *  city has arrives with its own id and its real position. */
export function mergeCityAreas(raw: RawCityArea[]): Area[] {
  const seen = new Set(continuityAreas.map((a) => nameKey(a.name)));
  const list: Area[] = [...continuityAreas];
  for (const r of raw) {
    const key = nameKey(r.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      id: `area-osm-${r.osmId}`,
      cityId: DESTINATION_CITY.id,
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
  const x = ((lng - CITY_BBOX.west) / (CITY_BBOX.east - CITY_BBOX.west)) * 100;
  const y = ((CITY_BBOX.north - lat) / (CITY_BBOX.north - CITY_BBOX.south)) * 100;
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
  g.__allyAreas = undefined;
  fetcherForTests = null;
}
