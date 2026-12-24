/* PM 2026-12-24, "No areas found for Margao yet" in production.
 *
 * Root cause: Margao is a LIVE (non-registry) city - it exists only in the
 * bundled LGD name baseline, not in the 43-city AREA_BASELINE - so the
 * /api/areas route had to geocode it (up to 10 s Google, then 10 s
 * Nominatim, sequential) and then run Overpass (2 passes x 10 s) and
 * Google Places (3 queries x 3 pages x 10 s). On Netlify the lambda is
 * killed at 10 s, the route's own 7 s deadline fired, and the fallback
 * served areasSnapshot + committedBaseline for the runtime-registered
 * city id - both EMPTY for a live city. The in-process cache dies with
 * the process, so every retry on a cold lambda hit the same wall.
 *
 * Fix, pinned here:
 *   1. every network call in the chain is short enough that one attempt
 *      fits the serverless budget (4 s per fetch, geocode raced at 3.5 s,
 *      one Overpass pass and two Google pages for a floorless city);
 *   2. a successful live fetch is persisted to Supabase (city_areas) and
 *      every later request - cold or warm - reads it FIRST, so the
 *      dropdown is never empty twice. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FE, p), "utf8");

const AREAS = read("lib/areas.ts");
const STATE_CITIES = read("lib/stateCities.ts");
const PERSIST = read("lib/persist.ts");
const ROUTE = read("app/api/areas/route.ts");

describe("the live chain fits the serverless budget", () => {
  test("per-fetch timeout is 4s, not 10s", () => {
    assert.match(AREAS, /const FETCH_TIMEOUT_MS = 4_000;/);
    assert.doesNotMatch(AREAS, /const FETCH_TIMEOUT_MS = 10_000;/);
  });

  test("geocode races Google and Nominatim at 3.5s each instead of sequential 10s", () => {
    assert.match(STATE_CITIES, /const GEOCODE_TIMEOUT_MS = 3_500;/);
    assert.match(STATE_CITIES, /AbortSignal\.timeout\(GEOCODE_TIMEOUT_MS\)/);
    assert.match(STATE_CITIES, /nominatimSearchFirst\(q, GEOCODE_TIMEOUT_MS\)/);
    assert.match(STATE_CITIES, /Promise\.all\(\[google, nomi\]\)/);
    assert.doesNotMatch(STATE_CITIES, /AbortSignal\.timeout\(10_000\)/);
  });

  test("a city with no baseline gets ONE Overpass pass, not two", () => {
    assert.match(AREAS, /const passes = quiet \? OVERPASS_PASSES : 1;/);
    assert.match(AREAS, /for \(let pass = 1; pass <= passes; pass\+\+\)/);
  });

  test("Google Text Search reads at most two pages", () => {
    assert.match(AREAS, /for \(let page = 0; page < 2; page\+\+\)/);
  });
});

describe("fetched city areas persist to Supabase across lambdas", () => {
  test("persist.ts reads and writes the city_areas table", () => {
    assert.match(PERSIST, /export async function fetchPersistedCityAreas\(cityName: string\)/);
    assert.match(PERSIST, /sbSelect\(\s*"city_areas"/);
    assert.match(PERSIST, /export async function persistCityAreas\(/);
    assert.match(PERSIST, /sbUpsert\(\s*"city_areas",/);
    assert.match(PERSIST, /"city_name,name"/);
  });

  test("reads never break the route: sbSelect (non-strict) answers [] on failure", () => {
    const fn = PERSIST.slice(PERSIST.indexOf("export async function fetchPersistedCityAreas"));
    assert.match(fn, /sbSelect\(/);
    assert.doesNotMatch(fn.slice(0, fn.indexOf("sbSelect")), /sbSelectStrict/);
  });
});

describe("the /api/areas route uses the persisted list", () => {
  test("a live city with a persisted list is answered from Supabase before any geocoding", () => {
    const liveBranch = ROUTE.slice(ROUTE.indexOf("const live = stateCities.liveCoordsFor"));
    assert.ok(liveBranch.indexOf("fetchPersistedCityAreas(city)") < liveBranch.indexOf("geocodeCity"),
      "persisted check comes before the geocode");
    assert.match(liveBranch, /if \(persisted\.length > 0\) return Response\.json\(\{ areas: persisted \}\);/);
  });

  test("a successful live fetch is mirrored to Supabase, fire-and-forget", () => {
    assert.match(ROUTE, /void persistCityAreas\(\s*city,/);
  });

  test("the deadline fallback merges persisted areas with snapshot + baseline", () => {
    const fallback = ROUTE.slice(ROUTE.indexOf("answering with what is known"));
    assert.match(fallback, /fetchPersistedCityAreas\(city\)/);
    assert.match(fallback, /Response\.json\(\{ areas: \[\.\.\.knownAreas, \.\.\.persisted\] \}\)/);
  });
});

describe("PM 2026-12-24: a floorless city's live chain fits the budget", () => {
  test("for a city with no baseline, OSM and Google race in parallel under one 6s cap", () => {
    const fn = AREAS.slice(AREAS.indexOf("async function fetchCityAreas"));
    assert.match(fn, /if \(!quiet\) \{[\s\S]*?Promise\.race\(\[p, new Promise<null>/);
    assert.match(fn, /cap\(overpassFetch\(cityId, quiet\)[\s\S]*?6_000\)/);
    assert.match(fn, /cap\(googleFetch\(cityId, quiet\)[\s\S]*?6_000\)/);
  });

  test("the route answers within 9s, leaving room under Netlify's 10s kill", () => {
    assert.match(ROUTE, /setTimeout\(\(\) => reject\(new Error\("areas deadline"\)\), 9_000\)/);
  });
});
