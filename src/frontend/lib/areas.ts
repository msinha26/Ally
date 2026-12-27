/* ===========================================================================
   The city's areas - fetched at RUN TIME, never seeded into the dropdown.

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
     process serves the last successful fetch, then the COMMITTED BASELINE
     (below), rather than showing an empty city. It is an availability
     fallback, not the data source; the next successful fetch enriches it.

   THE BASELINE (PM rule 2026-12-06: "Pls fix to ensure that area is fetched
   reliably every time").

   The free Overpass mirrors cannot be a per-request source for a dropdown a
   person is waiting on. Measured that day, the SAME query for Jaipur
   returned 53 areas, then 502/504/HTML a minute later, then 49, then 8; Pune
   and Mumbai returned nothing at all. They rate-limit per IP and answer HTTP
   200 with an HTML page when they do. Retrying inside a web request cannot
   fix that: the request has to answer in under a second, and the mirror may
   simply be refusing.

   So the fetch moved OUT of the request path. scripts/fetch-area-baseline.ts
   asks once, offline and patiently, for every registry city, and commits the
   answer to lib/areaBaseline.ts. A city's neighbourhoods change on the order
   of years, so asking once is not a cache - it is the right shape for the
   data. This is REFERENCE data, not the seeded demo data the 2026-12-03 rule
   banned: every name and centroid is real OpenStreetMap data for that real
   city, exactly as lib/stateCitiesBaseline.ts holds real state-city rows.

   The live fetch still runs and still wins a name collision, because its
   centroid is the current one. The baseline only ever ADDS: a thin live
   answer (one throttled mirror, one Google Text Search page) can never make
   the dropdown shorter than the list already known to be real.
   =========================================================================== */

import type { Area } from "./types.ts";
import { metresBetween } from "./rules.ts";
import { cityById } from "./cities.ts";
import { AREA_BASELINE } from "./areaBaseline.ts";
import { nominatimSearchFirst } from "./nominatim.ts";

/* ANY CITY (PM scope 2026-12-03): the registry serves whichever city the
   acting person is setting up in. One cache entry per city, one Overpass
   query per city - the bbox comes from lib/cities.ts, never from a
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
/* NO DEFAULT CITY. PM 2026-12-14: "REMOVE ALL BANGALORE . BENGALURU
   SEED DATA FOR LOCATION / AREA/ CITY". This was CITY_ID, so a process
   that had not yet been told whose city it is serving was serving
   Bengaluru's - and every drift back to it (the area route's finally,
   a concurrent render) landed here. An empty id belongs to no city, so
   cityById misses and nothing is served on it. */
let activeCityId = "";
/* Whether the active city is one the registry actually knows.
 *
 * PM report 2026-12-13: someone who moved to MAMIT was shown Bengaluru's
 * areas - HBR Layout, Jayanagar, Koramangala - to pick from. The line
 * below used to read `cityById(cityId) ? cityId : CITY_ID`, so a city the
 * registry had never heard of silently became the default one. Mamit is
 * in the bundled LGD list but carries no coordinates, so it is not a
 * registry city, so every one of its residents got Bengaluru.
 *
 * PM 2026-12-13: "REMOVE ALL DEFAULTS TO Bengaluru". It starts FALSE as
 * well, so a process that has not been told whose city it is serving does
 * not quietly serve Bengaluru's until somebody notices.
 *
 * The id still falls back, because cityBbox() may not be null - but the
 * fact that it fell back is now recorded, and no area is served on it.
 * Nothing is better than another city's: "DO NOT ASSUME DESTINATION CITY
 * TO BE BENGALURU" (PM rule 2026-12-04). The real list arrives when
 * GET /api/areas geocodes and registers the city, which it already does.
 */
let activeCityKnown = false;
export function setActiveCity(cityId: string): void {
  activeCityKnown = !!cityById(cityId);
  /* An unknown city does not become Bengaluru. It becomes NO city. */
  activeCityId = activeCityKnown ? cityId : "";
}

/** False when the person's city is not in the registry yet, in which case
 *  no area list is honest and none is given. */
export function activeCityIsKnown(): boolean {
  return activeCityKnown;
}

/** Which city the registry is serving right now.
 *
 *  Exported so a caller that must switch it TEMPORARILY can put it back.
 *  PM 2026-12-07: a user in one city saw "Barapeta" (Assam) in their area
 *  dropdown. /api/areas sets this from a QUERY PARAMETER - it is how the
 *  onboarding city picker loads a city's areas - and it never put it
 *  back, so one person choosing a city during onboarding moved the
 *  registry for everyone else in the process until the next page render
 *  reset it. */
export function activeCity(): string {
  return activeCityId;
}

/** The active city's bounding box, from the registry. */
function cityBbox(cityId: string) {
  return cityById(cityId)!.bbox;
}

/* The eight hand-written Bengaluru areas in seed.ts used to be merged
   into Bengaluru's list here, with invented map positions. PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION
   / AREA/ CITY". They are gone: the committed baseline is real
   OpenStreetMap data for the city, and Bengaluru has 298 of its own, so
   nothing is lost by dropping eight seeded duplicates of them. No city
   gets areas from a hand-written list any more. */

/** suburb = a named locality (Koramangala, Indiranagar); quarter = a large
 *  named division of one. neighbourhood is skipped on purpose: on OSM it
 *  includes single streets and complexes, which is not "an area" to a
 *  person choosing from a dropdown. hamlet and village ARE included:
 *  in a small town (Along, Arunachal Pradesh) the places a person would
 *  call their area are tagged village/hamlet, and a suburb/quarter-only
 *  query returns nothing at all there (PM report 2026-12-15: "no area
 *  is displayed for Along?"). */
export function overpassQuery(cityId: string) {
  const b = cityBbox(cityId);
  return (
    `[out:json][timeout:25];` +
    `node["place"~"^(suburb|quarter|hamlet|village)$"](${b.south},${b.west},${b.north},${b.east});` +
    `out;`
  );
}

/** The city's areas by ADMINISTRATIVE CONTAINMENT, not by proximity.
 *
 *  PM report 2026-12-27: the areas dropdown for NORTH DELHI offered
 *  Kalkaji (South Delhi), Kalyan Puri (East Delhi) and Kanjhawala (North
 *  West Delhi). Measured against the live API: the bbox query above
 *  returns 421 areas for North Delhi; this one returns 14, and every one
 *  of them is really in the district.
 *
 *  The cause is that a bounding box is a RECTANGLE and a district is not.
 *  A live-registered city's box is a fixed +/-0.25 degrees around its
 *  centroid (cities.ts), about 55 x 49 km at Delhi's latitude - which
 *  contains most of the NCT. It was never a containment test; it was
 *  "near enough", and for a city that is one district of a larger
 *  metropolis "near enough" is the whole metropolis.
 *
 *  The name lookup is ANCHORED to the city's own box, so "North Delhi"
 *  cannot match a same-named boundary somewhere else in the world.
 *
 *  Not every place has a boundary relation - a small town (Along,
 *  Arunachal Pradesh) has none, and this query returns NOTHING there.
 *  Verified against the live API. The caller therefore falls back to the
 *  bbox query, which is still the right answer for a town that is not
 *  subdivided. */
export function overpassAreaQuery(cityId: string) {
  const b = cityBbox(cityId);
  const name = cityById(cityId)!.name.replace(/["\\]/g, "");
  return (
    `[out:json][timeout:25];` +
    `rel["boundary"="administrative"]["name"="${name}"]` +
    `(${b.south},${b.west},${b.north},${b.east});` +
    `map_to_area->.a;` +
    `node(area.a)["place"~"^(suburb|quarter|hamlet|village)$"];` +
    `out;`
  );
}

/** Overpass mirrors, tried in order. Public, no key, no account.
 *
 *  Measured 2026-12-06 against the live query for Jaipur: overpass-api.de
 *  and overpass.private.coffee both answer with real JSON (53 areas);
 *  overpass.kumi.systems answered an HTML error page on every attempt, so
 *  it is no longer in the list - a mirror that never parses is not a
 *  fallback, it is two wasted seconds before the real one. nchc.org.tw and
 *  maps.mail.ru were added 2026-12-15 for the same reason: the two
 *  original mirrors throttle per IP hard (502/HTML within a minute of
 *  each other, PM logs for Visakhapatnam and Along), and a four-mirror
 *  list is what makes a cold dropdown reliably populate. */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  /* overpass.nchc.org.tw was here until 2026-12-21 and no longer has a
     DNS record at all - every attempt failed with ENOTFOUND, twice per
     fetch (the mirrors are tried in two passes), for nothing.
     kumi.systems is the mirror lib/stateCities.ts already uses. */
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

/** How many times to walk the whole mirror list before giving up.
 *
 *  The mirrors throttle per IP and recover within seconds: the same query
 *  that returned 53 Jaipur areas returned 502/504/HTML a minute later.
 *  One pass over two mirrors is a coin toss; two passes with a pause
 *  between them is what makes a cold dropdown reliably populate. */
const OVERPASS_PASSES = 2;
/* PM 2026-12-24: shorter pause - the second pass exists to ride out a
   per-IP throttle that recovers in seconds, and within a serverless 10 s
   budget every second counts (Margao's empty dropdown). */
const OVERPASS_RETRY_PAUSE_MS = 800;

/** Below this, a city's list is not credible as "the areas of a city" -
 *  it is one stray node or a handful of Text Search colonies. A thin list
 *  is not served as if it were the city; the next source is asked and its
 *  results are ADDED (PM report 2026-12-06: Jaipur offered five obscure
 *  colonies - "Housing Board", "Tanaji Marg Residential Colony" - while
 *  OpenStreetMap had Bani Park, Vaishali Nagar, Sodala and 50 more). */
const MIN_CREDIBLE_AREAS = 10;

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
/** Per-mirror timeout. 20 s was measured when mirrors were tried ONE AT A
 *  TIME - 4 mirrors x 2 passes could then block a page for minutes (PM
 *  2026-12-16: "User Login takes > 30 seconds" - the post-login /home render
 *  waited on exactly this chain). Mirrors are now raced IN PARALLEL, so the
 *  wait is one timeout, not the sum.
 *
 *  PM 2026-12-24 ("No areas found for Margao yet" in production): for a
 *  live city with no committed baseline the whole chain - geocode +
 *  Overpass + Google - ran on timeouts of 10 s each, so the Netlify lambda
 *  (10 s limit) was killed mid-fetch and the route's deadline fallback had
 *  nothing to serve. 4 s per call keeps one full attempt inside the route's
 *  7 s answer deadline; a miss is covered by the Supabase-persisted list
 *  (persist.fetchPersistedCityAreas), which any earlier warm lambda wrote. */
const FETCH_TIMEOUT_MS = 4_000;

/** What the live source returns for one area. `osmId` is null when the
 *  area came from the Google fallback, whose ids are minted from the name. */
export interface RawCityArea { osmId: number | null; name: string; lat: number; lng: number; }

/** The process-wide cache, one entry per city. Survives dev hot reloads,
 *  like the store. */
const g = globalThis as unknown as {
  __allyAreasByCity?: Map<string, { at: number; list: Area[] }>;
  __allyTypedAreasByCity?: Map<string, Area[]>;
};
const cacheMap = () => (g.__allyAreasByCity ??= new Map());
/* Areas a person TYPED in onboarding and that were geocoded into real pins
   (registerTypedArea). Kept apart from the fetch cache because the live
   refresh REBUILDS that cache from Overpass + baseline - without this
   registry the typed area would vanish from the dropdown the moment the
   background refresh landed (PM report 2026-12-16: "Devinagar vanished
   again"). */
const typedMap = () => (g.__allyTypedAreasByCity ??= new Map<string, Area[]>());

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
export function areasSnapshot(forCity?: string): Area[] {
  if (forCity) return cityById(forCity) ? (cacheMap().get(forCity)?.list ?? []) : [];
  return activeCityKnown ? (cacheMap().get(activeCityId)?.list ?? []) : [];
}

/* WHAT EVERY ID THIS PROCESS HAS EVER MINTED WAS CALLED.
 *
 * PM report 2026-12-20: "User selected 'Chhawla' from the curation
 * dropdown but the selected dropdown value was not retained after
 * displaying curation for it."
 *
 * An area's id depends on WHICH SOURCE answered that fetch - Overpass
 * gives area-osm-<osmId>, the Google fallback gives area-g-<name-key>,
 * because it has no osmId to use. The same neighbourhood, two ids. And
 * the Overpass mirrors fail routinely, so the list is rebuilt from
 * Google, every id in it changes, and anything holding the old one is
 * holding a dead reference: the dropdown's value matches no option, and
 * buildPicksAsync's `if (!area) return;` empties the rails.
 *
 * The id SCHEME is deliberately left alone - stored ids and the area_id
 * on every mirrored request point at the old shape. The lookup heals
 * instead: an id is remembered with the name it was minted for, and a
 * miss is resolved by that name against the current list.
 *
 * Bounded, and nothing personal: public neighbourhood names, which is
 * what the area list already is. */
const nameOfId = new Map<string, string>();
const NAME_OF_ID_MAX = 5_000;

function rememberAreaId(id: string, name: string): void {
  if (nameOfId.has(id)) return;
  if (nameOfId.size >= NAME_OF_ID_MAX) nameOfId.clear();
  nameOfId.set(id, name);
}

export function areaById(id: string): Area | undefined {
  const list = areasSnapshot();
  const exact = list.find((a) => a.id === id);
  if (exact) return exact;
  /* The source changed under a held id. Resolve by the name it was
     minted for - and only ever to an area the city still has, so this
     can never invent one that is genuinely gone. */
  const known = nameOfId.get(id);
  if (!known) return undefined;
  const key = nameKey(known);
  return list.find((a) => nameKey(a.name) === key);
}

/** An area from a stored id, falling back to the name stored beside it.
 *
 *  The id is always preferred: when it is live it is exactly right. The
 *  name only answers when the id no longer resolves - the source that
 *  minted it was not the source that answered this time (PM 2026-12-20).
 *  Returns undefined when the city genuinely no longer has the area, so
 *  this can never invent one. */
export function areaByIdOrName(
  id: string | null | undefined,
  name: string | null | undefined,
): Area | undefined {
  if (id) {
    const hit = areaById(id);
    if (hit) return hit;
  }
  return name ? areaByName(name) : undefined;
}

export function areaByName(name: string): Area | undefined {
  const key = nameKey(name);
  return key ? areasSnapshot().find((a) => nameKey(a.name) === key) : undefined;
}

/* ----------------------------------------------------------------- fetch -- */

/** The city's areas, at run time. Serves the cache while it is fresh;
 *  refetches otherwise; serves the stale list rather than an empty city
 *  when the source is unreachable. */
export async function getAreas(forCity?: string): Promise<Area[]> {
  /* THE CITY IS CAPTURED ONCE, HERE, AND NEVER RE-READ.
     PM report 2026-12-14: "AREAS OF BANGALORE ARE DISPLAYED FOR URI."

     activeCityId is process-wide mutable state and this function awaits
     the network for up to 25 seconds. Every line below used to re-read
     it AFTER those awaits, so a second request landing mid-flight - the
     area route's own finally restoring its borrowed city is enough -
     moved this call's city out from under it, and the caller was handed
     whatever city the process had drifted to. On a cold start that is
     Bengaluru, which is why Uri was served Bengaluru's 298 areas.
     Reproduced in tests/unit/areas-city-race.test.ts.

     A caller may also name the city outright, which is what the area
     route does: then no ambient state is involved at all. */
  const cityId = forCity ?? activeCityId;
  const known = forCity ? !!cityById(forCity) : activeCityKnown;
  /* An unknown city has no areas Ally can honestly name. */
  if (!known) return [];
  const cache = cacheMap();
  const cached = cache.get(cityId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.list;

  /* PM 2026-12-16 ("User Login takes > 30 seconds"): a page must never wait
     on the area network. When the committed baseline has the city (43
     cities), it is served INSTANTLY - it is real OSM data, the same floor
     the failure path already used - and the live fetch runs in the
     BACKGROUND to enrich it. The cache entry is marked just-stale so the
     background refresh replaces it. */
  const base0 = baselineRaw(cityId);
  if (base0.length > 0) {
    const served = mergeCityAreas(base0, cityId);
    cache.set(cityId, { at: Date.now() - CACHE_TTL_MS + 60_000, list: served });
    const refresh = (async () => {
      try {
        const raw = await fetchCityAreas(cityId);
        if (!raw) return;
        /* Only replace if the cache still holds the baseline entry we just
           wrote (a fresher explicit fetch may have landed meanwhile). */
        const cur = cache.get(cityId);
        if (cur && cur.list === served) {
          cache.set(cityId, { at: Date.now(), list: mergeCityAreas(withBaseline(raw, cityId), cityId) });
        }
      } catch { /* background refresh is best-effort */ }
    })();
    pendingRefreshes.add(refresh);
    void refresh.finally(() => pendingRefreshes.delete(refresh));
    return served;
  }

  const raw = await fetchCityAreas(cityId);
  if (raw) {
    /* The baseline joins the live answer rather than being replaced by it:
       a live fetch can come back thin (one throttled mirror, one Google
       Text Search page) and a person must never see a SHORTER list than
       the one already known to be real. Live names win on a collision,
       because they carry the current centroid. */
    const merged = mergeCityAreas(withBaseline(raw, cityId), cityId);
    cache.set(cityId, { at: Date.now(), list: merged });
    return merged;
  }

  /* The source unreachable. PM rule 2026-12-06 ("ensure that area is
     fetched reliably every time"): the committed baseline answers, which
     is real OpenStreetMap data for this city, not seeded demo data - so
     this is degradation, not test data shown as real. Before the baseline
     existed this returned an empty list and the dropdown simply had
     nothing in it whenever the mirrors were rate-limiting, which was
     most of the time (PM report: Jaipur five junk colonies one minute,
     49 real areas the next, Pune and Mumbai nothing at all).

     Cached SHORT, not for six hours: the baseline is a floor, and the
     next render still tries the live source so a real fetch can enrich
     it. */
  const base = baselineRaw(cityId);
  if (base.length > 0) {
    const merged = mergeCityAreas(base, cityId);
    cache.set(cityId, { at: Date.now() - CACHE_TTL_MS + 60_000, list: merged });
    return merged;
  }

  /* No baseline for this city either (a city added since the last
     generation run): the honest empty state, retried a minute later. */
  if (!cached) {
    cache.set(cityId, {
      at: Date.now() - CACHE_TTL_MS + 60_000,
      list: [],
    });
  }
  return cache.get(cityId)!.list;
}

/** Test hook: wait for every background baseline refresh in flight. */
const pendingRefreshes = new Set<Promise<void>>();
export async function flushAreaRefreshesForTests(): Promise<void> {
  await Promise.all([...pendingRefreshes]);
}

/** Drop a city's cached area list, so the next getAreas fetches again.
 *  Used when the city itself MOVED - a baseline coordinate corrected
 *  after it turned out to have no areas (PM 2026-12-14, Peren) - since
 *  the cached list, empty or not, was found around the wrong place. */
export function forgetCityAreas(cityId: string): void {
  cacheMap().delete(cityId);
}

/** The committed baseline for a city, in the live source's own shape.
 *  Always the committed data, ignoring any test override - this is what the
 *  generator wrote, and what a test asserts against. */
export function committedBaseline(cityId: string): RawCityArea[] {
  return (AREA_BASELINE[cityId] ?? []).map((a) => ({
    osmId: a.osmId, name: a.name, lat: a.lat, lng: a.lng,
  }));
}

/** The baseline the FETCH uses, which a test may replace.
 *
 *  setAreaFetcherForTests exists so a test gets "no Overpass, and no Google
 *  either". The baseline is a THIRD source and has to obey the same rule, or
 *  a test that injects two areas silently gets those two plus 298 real
 *  Bengaluru ones - which is exactly what broke five tests the moment the
 *  generated baseline landed. resetAreasForTests therefore turns it OFF, and
 *  the two tests that are ABOUT the baseline turn it back on explicitly. */
let baselineForTests: RawCityArea[] | null = null;

export function setAreaBaselineForTests(list: RawCityArea[] | null): void {
  baselineForTests = list;
}

function baselineRaw(cityId: string): RawCityArea[] {
  return baselineForTests ?? committedBaseline(cityId);
}

/** The live answer, with any baseline area it did not mention added to it.
 *  Live wins a name collision: its centroid is the current one. */
function withBaseline(live: RawCityArea[], cityId: string): RawCityArea[] {
  const base = baselineRaw(cityId);
  if (base.length === 0) return live;
  const seen = new Set(live.map((a) => nameKey(a.name)));
  return [...live, ...base.filter((a) => !seen.has(nameKey(a.name)))];
}

async function fetchCityAreas(cityId: string): Promise<RawCityArea[] | null> {
  /* A test's fetcher replaces the whole live chain, so tests stay
     deterministic: no Overpass, and no Google either. */
  if (fetcherForTests) {
    try {
      return await fetcherForTests();
    } catch {
      return null;
    }
  }
  /* When the committed baseline has this city, the dropdown is already
     served real data and this whole chain is a background enrichment: its
     failures are expected (the free mirrors throttle constantly) and must
     not print errors on every page load. Warn only when there is NO
     baseline - that is the one case where a failure is user-visible. */
  const quiet = baselineRaw(cityId).length > 0;
  /* PM 2026-12-24 ("No areas found for New Delhi yet"): a city with NO
     baseline floor depends entirely on this chain succeeding once (the
     success is persisted to city_areas and every later lambda serves it).
     Sequential OSM-then-Google could not fit the serverless budget, so for
     floorless cities the two sources now run IN PARALLEL under one 6 s
     cap - one timeout covers both, instead of 4 s + up to 24 s. */
  if (!quiet) {
    const cap = <T>(p: Promise<T>, ms: number) =>
      Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
    const [osm, g] = await Promise.all([
      cap(overpassFetch(cityId, quiet).catch(() => null), 6_000),
      cap(googleFetch(cityId, quiet).catch(() => null), 6_000),
    ]);
    if (osm && osm.length >= MIN_CREDIBLE_AREAS) return osm;
    if (osm && osm.length > 0) {
      if (!g) return osm;
      const seen = new Set(osm.map((a) => nameKey(a.name)));
      return [...osm, ...g.filter((a) => !seen.has(nameKey(a.name)))];
    }
    return g;
  }
  const osm = await overpassFetch(cityId, quiet);
  if (osm && osm.length >= MIN_CREDIBLE_AREAS) return osm;
  /* OpenStreetMap first, Google second (PM, 2026-12-03) - but a THIN
     OpenStreetMap answer is real data and is never thrown away. Google
     Text Search is a relevance search, not a gazetteer: asked for
     "residential areas in Jaipur" it returns a handful of colonies ranked
     by wording. It may ADD to a real list; it may not replace one. */
  if (osm && osm.length > 0) {
    const extra = await googleFetch(cityId, quiet);
    if (!extra) return osm;
    const seen = new Set(osm.map((a) => nameKey(a.name)));
    return [...osm, ...extra.filter((a) => !seen.has(nameKey(a.name)))];
  }
  return googleFetch(cityId, quiet);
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
async function googleFetch(cityId: string, quiet = false): Promise<RawCityArea[] | null> {
  const key = googleApiKey();
  /* PM rule 2026-12-04, verbatim: "i already said to use google API in
     case these free API fail". OpenStreetMap first, Google second - but
     a Google fallback without the key is not a fallback, and a silent
     skip looks exactly like a Google outage in the dev log. One line
     per process says which it was. */
  if (!key) {
    if (!warnedNoKey && !quiet) {
      warnedNoKey = true;
      console.warn(
        "[areas] Google fallback skipped: GOOGLE_MAPS_SERVER_KEY is not set - " +
          "the free mirrors failed and there is nothing behind them. Add the key to " +
          "src/frontend/.env.local (Places API, server-side) and restart."
      );
    }
    return null;
  }
  const city = cityById(cityId)!;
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
    /* A SMALL TOWN IS DIVIDED INTO VILLAGES, not neighbourhoods.
    
       PM report 2026-12-21: "No areas found for Basar yet", with the
       area question mandatory and nothing but "Not sure yet" to pick.
       Measured against the live Places API for Basar, Arunachal
       Pradesh: the first phrasing returned a government office and a
       circuit house, and the second returned the town itself, twice -
       so the filter correctly kept none of them and the dropdown was
       empty. Asking for VILLAGES returned twenty results, five of them
       typed `locality` with names of their own: Pading, Kakki, Nyigam,
       Loglu, Gori.
    
       The STATE is named here and not above because this phrasing is
       the one that needs it - "Basar" alone is a town in Arunachal
       Pradesh and another in Telangana - and because "near" rather
       than "in" is what widens the search to the villages around a
       town too small to have anything inside it. Third, so a city with
       real neighbourhoods never reaches it. */
    `villages near ${city.name}${city.state ? ` ${city.state}` : ""}`,
  ];
  for (const textQuery of queries) {
    let pageToken: string | undefined;
    /* PM 2026-12-24: two pages, not three - each page is a billed request
       under the 4 s timeout, and the first page already carries the
       locality-typed results; the route's deadline and the persisted list
       cover the rest. */
    for (let page = 0; page < 2; page++) {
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
        if (!quiet)
          console.warn(`[areas] Google fallback for ${cityId}: http ${res.status}`);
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
  if (out.length === 0 && !quiet)
    console.warn(`[areas] Google fallback for ${cityId}: no result passed the area filter`);
  return out.length > 0 ? out : null;
}

/** One mirror, one attempt. Returns the parsed areas, or a status string
 *  saying why not - never throws, so the caller just walks the list.
 *
 *  Two things here were the live defect of 2026-12-06:
 *
 *  - The query went as `?data=<urlencoded>` on a GET. Overpass's own
 *    documented form is a POST with the query as the body, and the GET
 *    form is what the CDN in front of a throttling mirror mangles.
 *  - A throttled mirror answers HTTP **200** with an HTML page. `res.ok`
 *    was therefore true, `res.json()` threw, and the catch logged a bare
 *    "SyntaxError" - which reads like a bug in our query rather than
 *    "the mirror is rate-limiting us". The content type is now checked
 *    before parsing and the status says `throttled (html)` instead. */
async function overpassAttempt(
  endpoint: string,
  cityId: string,
  mode: "admin" | "bbox" = "bbox",
): Promise<{ areas: RawCityArea[] } | { status: string }> {
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      body: mode === "admin" ? overpassAreaQuery(cityId) : overpassQuery(cityId),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { "User-Agent": OVERPASS_USER_AGENT, "Content-Type": "text/plain" },
    });
    if (!res.ok) return { status: `http ${res.status}` };
    /* HTTP 200 + text/html is a throttle or error page, not an answer. */
    const ctype = res.headers.get("content-type") ?? "";
    if (!/json/i.test(ctype)) {
      return { status: `throttled (${ctype.split(";")[0] || "no content-type"})` };
    }
    const data = (await res.json()) as {
      elements?: Array<{ id: number; lat?: number; lon?: number; tags?: { name?: string } }>;
    };
    const areas: RawCityArea[] = [];
    for (const el of data.elements ?? []) {
      const name = el.tags?.name;
      if (!name || typeof el.lat !== "number" || typeof el.lon !== "number") continue;
      areas.push({ osmId: el.id, name: name.trim(), lat: el.lat, lng: el.lon });
    }
    if (areas.length === 0) return { status: "answered, but no named areas" };
    return { areas };
  } catch (e) {
    /* Mirror down, slow, or aborted. */
    return { status: String((e as Error).cause ?? (e as Error).name) };
  }
}

async function overpassFetch(cityId: string, quiet = false): Promise<RawCityArea[] | null> {
  const statuses: string[] = [];
  /* PM 2026-12-27: ADMINISTRATIVE CONTAINMENT FIRST. North Delhi's
     dropdown held Kalkaji, Kalyan Puri and Kanjhawala - South, East and
     North West Delhi - because the bbox below is a rectangle and a
     district is not. One race over the mirrors, so a city that HAS a
     boundary relation (every metropolis, which is exactly where the bug
     bites) costs no extra time: the answer arrives here and the bbox
     path is never walked.
     A place with no boundary relation answers zero - verified live for
     Along, Arunachal Pradesh - and falls through to the bbox query
     below, which is still right for a town that is not subdivided. */
  const byArea = await Promise.all(
    OVERPASS_ENDPOINTS.map((endpoint) => overpassAttempt(endpoint, cityId, "admin")),
  );
  let bestArea: RawCityArea[] | null = null;
  byArea.forEach((r, i) => {
    if ("areas" in r) {
      if (!bestArea || r.areas.length > bestArea.length) bestArea = r.areas;
    } else {
      statuses.push(`${OVERPASS_ENDPOINTS[i]} (admin): ${r.status}`);
    }
  });
  /* Non-empty means the boundary exists and these ARE its areas. A thin
     list is not a reason to widen back to the rectangle: fourteen areas
     that are really in North Delhi beat four hundred that are not. The
     caller still adds Google's results when it is below the floor. */
  if (bestArea && (bestArea as RawCityArea[]).length > 0) return bestArea;
  /* The mirrors throttle per IP and recover in seconds, so the list is
     walked more than once before Google is asked. The best result across
     all attempts is kept: a mirror that answers 12 areas beats one that
     answers 1, and a later pass never discards an earlier good answer. */
  let best: RawCityArea[] | null = null as RawCityArea[] | null;
  /* PM 2026-12-24: a city WITH a committed baseline is a background
     enrichment, so it may take both passes. A city WITHOUT one (a live
     city like Margao) is the one the person is staring at right now: give
     it ONE fast pass, not a slow double - the deadline fallback has the
     Supabase-persisted list, but the live answer is the better one. */
  const passes = quiet ? OVERPASS_PASSES : 1;
  for (let pass = 1; pass <= passes; pass++) {
    /* PM 2026-12-16: the mirrors are RACED, not walked - one slow mirror
       must not add its full timeout to the page. Worst case is now one
       timeout per pass, not mirrors x passes x timeout. */
    const results = await Promise.all(
      OVERPASS_ENDPOINTS.map((endpoint) => overpassAttempt(endpoint, cityId)),
    );
    results.forEach((r, i) => {
      if ("areas" in r) {
        if (!best || r.areas.length > best.length) best = r.areas;
      } else {
        statuses.push(`${OVERPASS_ENDPOINTS[i]} (pass ${pass}): ${r.status}`);
      }
    });
    if (best && best.length >= MIN_CREDIBLE_AREAS) return best;
    if (pass < passes) {
      await new Promise((r) => setTimeout(r, OVERPASS_RETRY_PAUSE_MS));
    }
  }
  if (best) {
    /* Thin, but real. Handed back so the caller can ADD Google's results
       to it rather than throw away genuine OpenStreetMap data. */
    if (!quiet)
    console.warn(
      `[areas] Overpass answered thin for ${cityId}: ${best.length} area(s), ` +
        `below the ${MIN_CREDIBLE_AREAS} needed to stand alone. ${statuses.join("; ")}`,
    );
    return best;
  }
  /* One line on the server console, so "areas aren't loaded yet" is
     diagnosable from the dev server log instead of being a mystery. */
  /* Only an error when no committed baseline is serving the city (that is
     when the dropdown would be empty). With a baseline, this is the
     expected, handled degradation of the background refresh - silent. */
  if (!quiet)
    console.warn(`[areas] every Overpass mirror failed for ${cityId}: ${statuses.join("; ")}`);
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
  /\bhousing (society|estate|complex|board)\b|\bco-?opera?tive\b|\b(lig|mig|ews)[ -]?housing\b|\bapartments?\b|\btowers?\b/i;

/** A name that is ONLY a block or sector designator, with no locality in
 *  it: "Block A", "C Block", "D Block". Observed verbatim in the live
 *  Jaipur list on 2026-12-06 alongside the real areas. Anchored on the
 *  WHOLE name on purpose, so "G Block - Shyam Nagar" - which does name a
 *  locality - still reaches the dropdown. */
const BARE_BLOCK = /^(?:block\s*[-#]?\s*[a-z0-9]{1,3}|[a-z0-9]{1,3}\s*block)$/i;

/** True when a name is an area a person would pick, not a building or a
    complex. Pure, so the junk filter is tested. */
export function looksLikeAnArea(name: string): boolean {
  const n = name.trim();
  /* A single letter or a bare number is not a place anyone picks. */
  if (n.length < 3) return false;
  if (BARE_BLOCK.test(n)) return false;
  return !NOT_AN_AREA.test(n);
}

export function mergeCityAreas(raw: RawCityArea[], forCity?: string): Area[] {
  const cityId = forCity ?? activeCityId;
  /* TEST-ONLY, and empty in production. The eight hand-written
     Bengaluru areas in seed.ts (HSR Layout, Koramangala, ... with
     invented map positions) used to be merged in HERE for Bengaluru,
     so real Bengaluru users saw seeded areas among their real ones.
     PM 2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR
     LOCATION / AREA/ CITY". Nothing in production injects them now;
     the integration suites' fixture graph is built on those ids, so a
     suite installs them itself and says so. */
  const continuity = continuityForTests.filter((a) => a.cityId === cityId);
  const seen = new Set(continuity.map((a) => nameKey(a.name)));
  /* Dedupe by ID as well as by name: the id is minted from the source's
     osmId, and the same OSM element can reach this list under two
     different names (live answer plus committed baseline, or twice in one
     Overpass answer). Name-dedupe alone lets both through with the SAME
     area-osm-<id>, and React then crashes on two children with one key. */
  const seenIds = new Set(continuity.map((a) => a.id));
  const list: Area[] = [...continuity];
  /* Typed areas ride along with every rebuild of the list (baseline serve,
     live refresh, cache hit): a person's own typed neighbourhood is a fact
     about their city and must not disappear when the sources are re-merged. */
  for (const t of typedMap().get(cityId) ?? []) {
    const tKey = nameKey(t.name);
    if (!seen.has(tKey) && !seenIds.has(t.id)) {
      seen.add(tKey);
      seenIds.add(t.id);
      list.push(t);
    }
  }
  for (const r of raw) {
    const key = nameKey(r.name);
    if (!key || seen.has(key) || !looksLikeAnArea(r.name)) continue;
    const id = r.osmId == null
      ? `area-g-${key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
      : `area-osm-${r.osmId}`;
    if (seenIds.has(id)) continue;
    seen.add(key);
    seenIds.add(id);
    rememberAreaId(id, r.name);
    list.push({
      id,
      cityId,
      name: r.name,
      centroid: { lat: r.lat, lng: r.lng },
      plot: plotFor(r.lat, r.lng, cityId),
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

/** A runtime area's percentage position on the schematic map surface, from
 *  its real coordinates. Clamped, so a border node never falls off the map. */
function plotFor(lat: number, lng: number, cityId: string): { x: number; y: number } {
  const b = cityBbox(cityId);
  const x = ((lng - b.west) / (b.east - b.west)) * 100;
  const y = ((b.north - lat) / (b.north - b.south)) * 100;
  const clamp = (v: number) => Math.min(96, Math.max(4, Math.round(v)));
  return { x: clamp(x), y: clamp(y) };
}

/** The nearest areas to a given one, by real straight-line distance over
    the RUNTIME list. Home's "Looking for a place?" reads this: what the
    person sees near their office is the city's own areas, measured from
    the office area's centroid - never a list someone typed into the
    code. */
/* An area the PERSON named, that neither source knew.
 *
 * PM 2026-12-08: "When user tries to add 'Kalyanpur' and press ADD, the
 * entered Kalyanpur value vanishes from UI and doesnt get stored."
 *
 * Both halves were true. The screen held it in state the control could
 * not render, and applyOnboardingAnswers then looked it up with
 * areaByName, got nothing and dropped it - so a person in a town the
 * area sources do not cover could not say where they live at all.
 *
 * Dwarka is the case that found it. Overpass is throttled or 502 for it,
 * and Google's text search inside its bbox returns apartment complexes
 * and temples; across repeated calls it yielded one genuine neighbourhood
 * ONCE and none the next time. The data is not there to fetch, so the
 * typed name is not a fallback - it is the only source there is.
 *
 * It is GEOCODED before it is kept, for two reasons that are really one:
 * constitution rule 4 says a pin sits at a neighbourhood centroid, and
 * every distance, every nearest-areas list and every match radius is
 * measured from that centroid. An area with no position is not a cheaper
 * area, it is one that silently breaks all of them. Within the city's own
 * bbox, so "Kalyanpur" cannot resolve to a Kalyanpur in another state.
 *
 * Returns null when it cannot be placed. The caller then keeps the
 * person's words without a pin rather than inventing a position. */
export async function registerTypedArea(name: string): Promise<Area | null> {
  const clean = name.trim();
  if (!clean || !looksLikeAnArea(clean)) return null;

  const existing = areaByName(clean);
  if (existing) return existing;

  /* Captured once, like getAreas: this awaits a geocoder and every line
     after the await used to re-read the process-wide active city (PM
     report 2026-12-14, the Uri defect). */
  const cityId = activeCityId;
  const city = cityById(cityId);
  if (!city) return null;
  const b = city.bbox;

  /* Google Places first when a key exists; otherwise - or when Google
     fails - Nominatim, OSM's keyless geocoder (PM report 2026-12-15: a
     typed area in a small city must still get a real pin without a
     Google key). Either way the point must land inside the city's own
     box, so a common neighbourhood name cannot resolve to the same
     name in another city. */
  let point: { lat: number; lng: number } | null = null;
  const key = googleApiKey();
  if (key) {
    try {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "places.displayName,places.location",
        },
        body: JSON.stringify({
          textQuery: `${clean}, ${city.name}`,
          maxResultCount: 1,
          locationRestriction: {
            rectangle: {
              low: { latitude: b.south, longitude: b.west },
              high: { latitude: b.north, longitude: b.east },
            },
          },
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          places?: Array<{ location?: { latitude?: number; longitude?: number } }>;
        };
        const loc = data.places?.[0]?.location;
        if (typeof loc?.latitude === "number" && typeof loc?.longitude === "number") {
          point = { lat: loc.latitude, lng: loc.longitude };
        }
      }
    } catch {
      /* Google unreachable: Nominatim below still places the area. */
    }
  }
  if (!point) {
    const hit = await nominatimSearchFirst(`${clean}, ${city.name}, India`);
    if (hit) point = { lat: hit.lat, lng: hit.lng };
  }
  /* The city's own box, with a small margin: the pin must be THIS city's
     area, never a same-named place elsewhere. */
  const PAD = 0.05;
  if (
    !point ||
    point.lat < b.south - PAD || point.lat > b.north + PAD ||
    point.lng < b.west - PAD || point.lng > b.east + PAD
  ) return null;

  /* Added to the live list under the person's OWN spelling, not the
     geocoder's: they named their neighbourhood and that is what the
     screens should say back to them. */
  const area: Area = {
    id: `area-typed-${nameKey(clean).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
    cityId,
    name: clean,
    centroid: { lat: point.lat, lng: point.lng },
    plot: plotFor(point.lat, point.lng, cityId),
  };
  /* Record in the typed registry FIRST, so the next list rebuild (the
     background refresh) re-merges it instead of dropping it. */
  const registry = typedMap().get(cityId) ?? [];
  if (!registry.some((a) => a.id === area.id)) {
    typedMap().set(cityId, [...registry, area]);
  }
  const cached = cacheMap().get(cityId);
  if (cached) {
    /* Guard the id too: the typed name is checked above by name, but a
       list rebuilt while this geocoding was in flight may already hold
       the same id, and a duplicate key crashes the screens that render
       the list. */
    if (!cached.list.some((a: Area) => a.id === area.id)) {
      cached.list = [...cached.list, area].sort((x, y) => x.name.localeCompare(y.name));
    }
  } else {
    cacheMap().set(cityId, { at: Date.now(), list: [area] });
  }
  return area;
}

/* PM 2026-12-08, verbatim: "In the housing section, show approx distance
   from the office / college to suggested area and sort them from nearest
   to farthest." The sort was already nearest-first; what was missing was
   the distance itself. This is the same measured list nearestAreas has
   always built, with the metres kept beside each area so the housing
   panel can print an approx distance next to every suggested area.

   The metres are centroid-to-centroid straight-line (metresBetween), so
   the panel says "approx" / "about" and never claims a road distance. */
export function nearestAreasWithDistance(
  areaId: string,
  count: number,
): { area: Area; metres: number }[] {
  const from = areaById(areaId);
  if (!from) return [];
  return areasSnapshot()
    .filter((a) => a.id !== from.id)
    .map((a) => ({ area: a, metres: metresBetween(from.centroid, a.centroid) }))
    .sort((x, y) => x.metres - y.metres)
    .slice(0, count);
}

export function nearestAreas(areaId: string, count: number): Area[] {
  return nearestAreasWithDistance(areaId, count).map((x) => x.area);
}

/* ------------------------------------------------------------------ tests -- */

/** Pinned by tests/unit/areas.test.ts. Not for app code. */
export function setAreaFetcherForTests(fn: (() => Promise<RawCityArea[] | null>) | null): void {
  fetcherForTests = fn;
  /* TEST-ONLY, like resetAreasForTests below: injecting a fetcher means a
     suite is about to warm a registry, and these suites are about
     Bengaluru's. Production never calls this, which is what lets the
     production default go (PM 2026-12-13: "REMOVE ALL DEFAULTS TO
     Bengaluru"). */
  activeCityKnown = true;
}

/** TEST-ONLY. The seeded areas a suite's fixture graph is built on.
 *  Empty in production - no hand-written area reaches a real list. */
let continuityForTests: Area[] = [];

export function setContinuityForTests(list: Area[]): void {
  continuityForTests = list;
}

/** Pinned by tests/unit/areas.test.ts. Not for app code. */
export function resetAreasForTests(cityId: string, continuity: Area[] = []): void {
  continuityForTests = continuity;
  g.__allyAreasByCity = undefined;
  g.__allyTypedAreasByCity = undefined;
  /* The city is REQUIRED, with no default. It defaulted to Bengaluru,
     which was the last Bengaluru default left anywhere in this file
     (PM 2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR
     LOCATION / AREA/ CITY"). A suite that is about a city now says
     which one, rather than inheriting it. */
  activeCityId = cityId;
  activeCityKnown = true;
  fetcherForTests = null;
  /* No baseline by default in tests, for the same reason as no Overpass and
     no Google: a test's area list is the one the test injected. */
  baselineForTests = [];
}
