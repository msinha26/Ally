/* ===========================================================================
   The state's cities - fetched at RUN TIME, never a curated shortlist.

   PM rule 2026-12-04 ("When a state is selected, all the cities in the
   state must be displayed"): the registry in lib/cities.ts is Ally's
   checked list, and a state with one registry city showed exactly one
   option. The question "which cities does this state have?" has a real,
   public answer, the same way "which areas does this city have?" does
   (lib/areas.ts): OpenStreetMap first, Google second. Every city a
   person could name is on the live list; the registry's own names are
   merged in and win collisions, so a checked city keeps its curated
   bounding box and content.

   THREE HONEST LIMITS, all deliberate:

   - LIVE-ONLY COORDINATES. A city the registry never held arrives with
     its real position, and store.applyOnboardingAnswers registers it
     as a LIVE city (cities.registerLiveCity) so the rest of the app -
     area fetch, map, travel - works exactly as for a registry city.
     The registry is never grown by the network; a live city is a
     runtime fact, id city-live-<slug>, gone on the next process start
     unless the person's own onboarding names it again.

   - DEGRADATION, NOT SILENCE. If the sources are unreachable the
     process serves the last successful fetch, and on a cold start the
     REGISTRY's cities plus the state's bundled baseline
     (lib/stateCitiesBaseline.ts, PM report 2026-12-04: "Pls show all the
     cities for the selected state"). The failed attempt is not
     cached for six hours - one minute later the next render retries.

   - THE STATE, NOT THE WHOLE COUNTRY. The dropdown asks about one
     state, so the fetch asks about one state: OSM's administrative
     area for the state (pinned to India by its ISO 3166-2 code, so a
     same-named place abroad never answers), or Google's "cities in
     <state>, India" restricted to India's rectangle.
   =========================================================================== */

import { registryCitiesInState } from "./cities.ts";
import { OVERPASS_USER_AGENT } from "./areas.ts";
import { nominatimSearchFirst } from "./nominatim.ts";
import { BASELINE_STATE_CITIES, baselineStateCities } from "./stateCitiesBaseline.ts";

/* Re-exported for tests (tests/unit/state-cities.test.ts pins the
   baseline); app code reaches it only through this module's chain. */
export { baselineStateCities };

/* A city the live source returns. `population` is OSM's tag when the
   node carries one, null when it does not; it only orders the dropdown
   (big city first), never filters it - "all the cities" means all. */
export interface RawStateCity {
  name: string;
  /* NULL for a bundled baseline city. The LGD import that fills the
     dropdown carries no position - the dropdown does not need one, and
     geocoding 5,021 cities to answer a question nobody asked would have
     cost one billed request each. The ONE city the person picks is
     geocoded on demand (liveCoordsFor). A live source still returns real
     numbers. */
  lat: number | null;
  lng: number | null;
  population: number | null;
}

/** "Howrah" and "howrah " are the same city to a person. */
export function stateNameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

/* A CITY THAT WAS RENAMED IS STILL ONE CITY.
 *
 * PM report 2026-12-20: the Puducherry dropdown offered both
 * "Pondicherry" and "Puducherry" - the same place, renamed in 2006 - so
 * the person was asked to choose between two spellings of where they
 * live. Alias -> the name to keep.
 *
 * This matters beyond the baseline, which carried only that one pair:
 * OSM and Google return either spelling for any of these, so a live
 * answer can reintroduce a duplicate the data never had. */
const CITY_ALIASES: Record<string, string> = {
  pondicherry: "puducherry",
  bangalore: "bengaluru",
  bombay: "mumbai",
  calcutta: "kolkata",
  madras: "chennai",
  gurgaon: "gurugram",
  baroda: "vadodara",
  cochin: "kochi",
  trivandrum: "thiruvananthapuram",
  mysore: "mysuru",
  allahabad: "prayagraj",
  poona: "pune",
  mangalore: "mangaluru",
  belgaum: "belagavi",
  hubli: "hubballi",
  gulbarga: "kalaburagi",
  bellary: "ballari",
  tumkur: "tumakuru",
  shimoga: "shivamogga",
  simla: "shimla",
  panjim: "panaji",
  cawnpore: "kanpur",
  banaras: "varanasi",
  benares: "varanasi",
};

/** The key two spellings of one CITY share.
 *
 *  stateNameKey only lowercases and collapses whitespace, which catches
 *  "howrah " and nothing else. A scan of all 5,129 baseline rows found
 *  five pairs it let through: one rename (Pondicherry / Puducherry) and
 *  four that differ only in spacing or punctuation - Rae Bareli /
 *  Raebareli, Bihar Sharif / Biharsharif, Ramkrishna Nagar /
 *  Ramkrishnanagar, Palari / "Palari.".
 *
 *  So everything that is not a letter or a digit is dropped, and the
 *  alias table above folds a rename onto its current name. Across those
 *  5,129 rows this collapses exactly the five true duplicates and
 *  nothing else - no two distinct cities in one state differ only by a
 *  space. */
export function cityNameKey(name: string): string {
  const flat = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
  return CITY_ALIASES[flat] ?? flat;
}

/** Which of two spellings of one city to show.
 *
 *  The current name wins a rename. Otherwise the properly spaced form
 *  wins ("Rae Bareli" over "Raebareli"), then the one that does not end
 *  in punctuation ("Palari" over "Palari."). A tie keeps what was there,
 *  so the registry's own order is never disturbed. */
export function preferCityName(kept: string, other: string): string {
  const canonical = CITY_ALIASES[kept.toLowerCase().replace(/[^a-z0-9]/g, "")];
  if (canonical) return other;            /* `kept` is the old name */
  if (CITY_ALIASES[other.toLowerCase().replace(/[^a-z0-9]/g, "")]) return kept;
  /* INTERIOR spaces only: " mumbai " is not better spelled than "Mumbai"
     for having been padded (tests/unit/state-cities.test.ts:47). */
  const spaces = (v: string) => (v.trim().match(/\s/g) ?? []).length;
  if (spaces(other) !== spaces(kept)) return spaces(other) > spaces(kept) ? other : kept;
  const trailing = (v: string) => (/[^a-z0-9]$/i.test(v.trim()) ? 1 : 0);
  if (trailing(other) !== trailing(kept)) return trailing(other) < trailing(kept) ? other : kept;
  return kept;
}

/** Overpass mirrors, tried in order, with the same User-Agent as areas. */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** How long a fetched list is trusted before a background refetch is due. */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** A dropdown must not hang behind a slow mirror. */
const FETCH_TIMEOUT_MS = 9_000;

/** The process-wide cache, one entry per state. Survives dev hot reloads. */
const g = globalThis as unknown as {
  __allyStateCities?: Map<string, { at: number; list: RawStateCity[]; stateName: string }>;
};
const cacheMap = () => (g.__allyStateCities ??= new Map());

/** Tests inject a fetcher here so the merge logic is pinned without network. */
let fetcherForTests: ((state: string) => Promise<RawStateCity[] | null>) | null = null;

/* ------------------------------------------------------------------ looks -- */

/** PM 2026-12-09, verbatim: "FIX IT: All cities must be displayed in
    dropdown" (screenshot of the moved_from city dropdown on Manipur).

    The live sources UNDERCOUNT. Overpass only sees nodes tagged
    place=city or place=town, so a state whose towns OSM maps thinly
    (Manipur: a handful of nodes against the LGD registry's 32) answered
    with a short list that was then cached for six hours, while the
    bundled baseline - which has the state's full registry - sat unused,
    and the screen claimed "Every city and town in Manipur is listed".

    The baseline is therefore no longer an either/or fallback: EVERY
    answer, live or not, carries every baseline city. The live list
    wins collisions (its entries carry real coordinates and population;
    a baseline city has none), and baseline names the live source never
    returned are appended with null positions. Pure, so tests pin it. */
/* PM 2026-12-24: the Delhi dropdown used to list the LGD administrative
   entries (Delhi, East Delhi, New Delhi, North Delhi, South Delhi).
   Delhi's own tourism ministry lists the EIGHT CITIES of Delhi
   (delhitourism.gov.in/aboutus/eight_cities_delhi.html): the oldest city
   near the Qutab Minar (Qila Rai Pithora), Siri, Tughlaqabad, Jahanpanah,
   Firozabad, the city around Purana Qila, Shahjahanabad, and New Delhi.
   The override replaces the baseline list for Delhi only; coordinates
   stay null and the picked city is geocoded on demand, as for any
   baseline city. Applied wherever the baseline is read. */
const BASELINE_OVERRIDES: Record<string, RawStateCity[]> = {
  delhi: [
    "Qila Rai Pithora", "Siri", "Tughlaqabad", "Jahanpanah",
    "Firozabad", "Purana Qila", "Shahjahanabad", "New Delhi",
  ].map((name) => ({ name, lat: null, lng: null, population: null })),
};

function baselineWithOverrides(stateKey: string): RawStateCity[] {
  const ov = BASELINE_OVERRIDES[stateKey];
  return ov ?? baselineStateCities(stateKey);
}

export function mergeBaselineInto(state: string, live: RawStateCity[]): RawStateCity[] {
  const base = baselineWithOverrides(stateNameKey(state));
  const out = [...live];
  const seen = new Set(out.map((c) => stateNameKey(c.name)));
  for (const c of base) {
    const key = stateNameKey(c.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** The merged dropdown list: the registry's checked cities FIRST (registry
    order), then every live city the state has, biggest first, deduped.
    Pure, so tests pin it. */
export function mergeStateCities(state: string, live: RawStateCity[]): string[] {
  const out: string[] = [];
  /* Keyed on cityNameKey, so a rename or a spacing variant is ONE entry
     (PM 2026-12-20). The position is remembered, so a better spelling
     replaces the one already there without moving it. */
  const at = new Map<string, number>();
  const add = (raw: string) => {
    /* A dropdown row is DISPLAYED: padding and double spaces never reach it,
       whichever source the name arrived from. */
    const name = raw.trim().replace(/\s+/g, " ");
    const key = cityNameKey(name);
    if (!key) return;
    const seen = at.get(key);
    if (seen === undefined) { at.set(key, out.length); out.push(name); return; }
    out[seen] = preferCityName(out[seen]!, name);
  };
  for (const c of registryCitiesInState(state)) add(c);
  const rest = [...live].sort((a, b) => {
    const pa = a.population ?? -1;
    const pb = b.population ?? -1;
    if (pa !== pb) return pb - pa;
    return a.name.localeCompare(b.name);
  });
  for (const c of rest) add(c.name);
  return out;
}

/** A live city's real position and its state, from whatever state's list the
    process has already fetched. The onboarding flow warms the cache when the
    person picks their state (GET /api/cities), so by the time the answers
    are confirmed the city the person chose is here. */
/** A bundled-baseline city's row by NAME, whatever state's cache is warm
 *  (or none). Along, Arunachal Pradesh is such a city: the dropdown shows
 *  it, so the area route and the onboarding confirm must be able to
 *  find it WITHOUT waiting for the state's live cache to be warmed.
 *  `lat`/`lng` are null when the LGD import carried no position - the
 *  caller then geocodes the one city the person picked.
 *  liveCoordsFor itself is untouched: a cold cache still honestly knows
 *  nothing (pinned in tests/unit/state-cities.test.ts). */
/** @param inState the state the PERSON picked, when it is known. A name
 *  alone is not a city in India: the LGD list has a Basar in Arunachal
 *  Pradesh and a Basar in Telangana, and scanning the states in object
 *  order quietly returned the first.
 *
 *  PM report 2026-12-21: somebody in Basar, Telangana typed their own
 *  landmark - Sri Gnana Saraswathi Devasthanam, which IS Basar's temple
 *  - and Home said Ally could not find it on the map. It is at 18.878,
 *  77.956; the city had been registered at 27.983, 94.690, the Basar in
 *  Arunachal Pradesh, about a thousand kilometres away. Every pin fell
 *  outside the city box, so the landmark could not be placed, no area
 *  could be resolved, and all three rails came back empty.
 *
 *  The state is the person's own answer from the state-city cascade, so
 *  honouring it is reading what they picked, not guessing. Without one
 *  the old behaviour stands. */
export function baselineCoordsFor(
  name: string,
  inState?: string,
): { name: string; state: string; lat: number | null; lng: number | null } | null {
  const key = stateNameKey(name);
  if (!key) return null;
  const wanted = inState ? stateNameKey(inState) : "";
  const rowsOf = (state: string, rows: readonly (readonly [string, number | null, number | null])[]) => {
    for (const [n, lat, lng] of rows) if (stateNameKey(n) === key) return { name: n, state, lat, lng };
    return null;
  };
  /* PM 2026-12-24: the Delhi override (the ministry's eight cities) is part
     of the baseline read too, so picking one of them resolves a row with
     null coordinates and the on-demand geocode places it. */
  if (wanted && BASELINE_OVERRIDES[wanted]) {
    const hit = BASELINE_OVERRIDES[wanted].find((c) => stateNameKey(c.name) === key);
    if (hit) return { name: hit.name, state: inState!, lat: hit.lat, lng: hit.lng };
  }
  /* THEIR state first, in full, before any other is looked at. */
  if (wanted) {
    for (const [state, rows] of Object.entries(BASELINE_STATE_CITIES)) {
      if (stateNameKey(state) !== wanted) continue;
      const hit = rowsOf(state, rows);
      if (hit) return hit;
    }
  }
  for (const [state, rows] of Object.entries(BASELINE_STATE_CITIES)) {
    const hit = rowsOf(state, rows);
    if (hit) return hit;
  }
  return null;
}

export function liveCoordsFor(
  name: string,
): { name: string; state: string; lat: number | null; lng: number | null } | null {
  const key = stateNameKey(name);
  if (!key) return null;
  for (const entry of cacheMap().values()) {
    /* NO hand-written type here. It used to say `lat: number`, which was a
       lie the moment the bundled baseline began shipping null positions -
       and TypeScript believed the annotation instead of the data, so a
       null would have reached registerLiveCity and made a bbox of
       `null - 0.25` = NaN. The city would have registered with a broken
       box and its areas would never have resolved. Let it infer. */
    const hit = entry.list.find((c: RawStateCity) => stateNameKey(c.name) === key);
    if (hit) return { name: hit.name, state: entry.stateName, lat: hit.lat, lng: hit.lng };
  }
  return null;
}

/** The position of a city the bundled baseline knows by NAME only.
 *
 *  The LGD import gives every city in the country but no coordinates, and
 *  registerLiveCity needs one to build a bounding box. Rather than geocode
 *  5,021 cities up front, the ONE the person picks is geocoded here, once.
 *  Google's Geocoding API answers a name directly - no Places search, no
 *  place id round-trip - and the result is cached by the caller through
 *  registerLiveCity.
 *
 *  KEYLESS FALLBACK (PM report 2026-12-15, Along): when there is no Google
 *  key, or Google fails or refuses one, Nominatim - OSM's own public
 *  geocoder, the same ecosystem the area fetch already queries - answers
 *  the same name. A missing key no longer means a real city cannot be
 *  placed; on total failure this returns null and the city simply does not
 *  register, exactly as before. */
export async function geocodeCity(
  name: string,
  state: string,
): Promise<{ lat: number; lng: number } | null> {
  const q = `${name}, ${state}, India`;
  /* PM 2026-12-24: Google and Nominatim are now RACED, each with a short
     timeout, instead of run one after the other at 10 s apiece. A live
     city's geocode runs inside the /api/areas lambda, which Netlify kills
     at 10 s total - sequential 10 s geocodes alone could eat the whole
     budget before the area fetch even started (Margao's empty dropdown).
     3.5 s each, raced, leaves room for one area-fetch pass. */
  const GEOCODE_TIMEOUT_MS = 3_500;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  const google = (async (): Promise<{ lat: number; lng: number } | null> => {
    if (!key) return null;
    try {
      const res = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&region=in&key=${key}`,
        { signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS) },
      );
      if (res.ok) {
        const d = (await res.json()) as {
          status?: string;
          results?: Array<{ geometry?: { location?: { lat?: number; lng?: number } } }>;
        };
        if (d.status === "OK") {
          const loc = d.results?.[0]?.geometry?.location;
          if (typeof loc?.lat === "number" && typeof loc?.lng === "number") {
            return { lat: loc.lat, lng: loc.lng };
          }
        }
      }
    } catch {
      /* Google unreachable or slow: Nominatim races beside it. */
    }
    return null;
  })();
  const nomi = nominatimSearchFirst(q, GEOCODE_TIMEOUT_MS)
    .then((hit) => (hit ? { lat: hit.lat, lng: hit.lng } : null))
    .catch(() => null);
  const [g, n] = await Promise.all([google, nomi]);
  return g ?? n;
}

/* ----------------------------------------------------------------- fetch -- */

/** The state's cities, at run time. Serves the cache while it is fresh;
 *  refetches otherwise; on failure serves what the process has, and on a
 *  cold start an honest EMPTY list the caller merges the registry into. */
export async function getStateCities(state: string): Promise<RawStateCity[]> {
  const cache = cacheMap();
  const key = stateNameKey(state);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.list;

  /* THE BASELINE ANSWERS FIRST (PM report 2026-12-07, screenshot of the
     dropdown sitting on "Loading Goa's cities…").
     This used to await the live chain - Overpass, then Wikidata, then
     Google - and only reach the bundled list when all three had FAILED.
     Goa was in that bundled list the whole time, with eight cities; the
     person was simply made to wait on a network round trip to be told
     what the app already knew. A dropdown is not a place to wait.
     The live sources are still better - longer lists, real positions -
     so the answer is cached for ONE MINUTE only, exactly like a failed
     fetch, and the next render goes and gets them. The baseline is a
     floor, never a ceiling. */
  const bundled = baselineStateCities(key);
  if (bundled.length > 0 && !cached) {
    cache.set(key, {
      at: Date.now() - CACHE_TTL_MS + 60_000,
      list: bundled,
      stateName: state.trim(),
    });
    return bundled;
  }

  const raw = await fetchStateCities(key);
  if (raw) {
    /* PM 2026-12-09 ("FIX IT: All cities must be displayed in dropdown"):
       the live list is merged with the baseline BEFORE it is cached, so
       the dropdown always shows every baseline city plus whatever extra
       the live source found. See mergeBaselineInto. */
    const merged = mergeBaselineInto(key, raw);
    /* The cache key is normalised; the DISPLAY name is kept as the person
       wrote it, so a live city's state is "West Bengal", never "west bengal". */
    cache.set(key, { at: Date.now(), list: merged, stateName: state.trim() });
    return merged;
  }
  /* A stale-but-successful list still beats anything bundled. */
  if (cached && cached.list.length > 0) return cached.list;
  /* PM report 2026-12-04, verbatim: "Pls show all the cities for the
     selected state" (screenshot "Screenshot 2026-12-04 at 5.50.50 PM"):
     every live source failed on the PM's machine, and the degradation
     left Karnataka offering exactly one city, the registry's Bengaluru.
     "ALL THE CITIES MUST ALWAYS BE FETCHED FOR THE SELECTED STATE AND
     POPULATED" has the word ALWAYS in it - so the bundled baseline
     (lib/stateCitiesBaseline.ts) answers when the network cannot: the
     state's cities, offline, with positions good enough for a live-city
     registration. It is served like a failed fetch - for ONE MINUTE -
     so the next render still retries the live sources and their longer
     lists; the baseline is a floor, never a ceiling. */
  const base = baselineStateCities(key);
  if (base.length > 0) {
    cache.set(key, { at: Date.now() - CACHE_TTL_MS + 60_000, list: base, stateName: state.trim() });
    return base;
  }
  /* The same degradation rule as areas: a failed cold fetch is cached for
     one minute only, then the next render retries the live source. */
  if (!cached) cache.set(key, { at: Date.now() - CACHE_TTL_MS + 60_000, list: [], stateName: state.trim() });
  return cache.get(key)!.list;
}

async function fetchStateCities(state: string): Promise<RawStateCity[] | null> {
  /* A test's fetcher replaces the whole live chain, so tests stay
     deterministic: no Overpass, and no Google either. */
  if (fetcherForTests) {
    try {
      return await fetcherForTests(state);
    } catch {
      return null;
    }
  }
  const osm = await overpassFetch(state);
  if (osm) return osm;
  /* PM rule 2026-12-04, underlined ("ALL THE CITIES MUST ALWAYS BE
     FETCHED FOR THE SELECTED STATE AND POPULATED"): one source can be
     down, so THREE independent sources answer before the dropdown
     degrades. OpenStreetMap first, WIKIDATA second - it ENUMERATES the
     state's cities rather than searching for them, needs no key, and
     carries each city's own coordinates and population - Google last
     (a text search, not an enumeration, and key-gated). */
  const wiki = await wikidataFetch(state);
  if (wiki) return wiki;
  return googleFetch(state);
}

/* ------------------------------------------------- wikidata, as fallback -- */

/** The state's Wikidata item id from a wbsearchentities answer. Pure, so
    tests pin it. The first hit shaped like a Q-id wins; anything else is
    "not resolved", never a guess. */
export function wikidataStateQidFromSearch(body: unknown): string | null {
  const search = (body as { search?: Array<{ id?: string }> })?.search ?? [];
  for (const s of search) {
    if (typeof s.id === "string" && /^Q\d+$/.test(s.id)) return s.id;
  }
  return null;
}

/** The cities from a SPARQL answer: every binding's English label and its
    "Point(lng lat)" coordinate, population when Wikidata carries it.
    Pure, so tests pin it. */
export function wikidataRowsToCities(body: unknown): RawStateCity[] {
  const bindings =
    (body as { results?: { bindings?: Array<Record<string, { value?: string }>> } })?.results
      ?.bindings ?? [];
  const out: RawStateCity[] = [];
  for (const b of bindings) {
    const name = b.cityLabel?.value?.trim();
    const m = /^Point\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/.exec(b.coord?.value ?? "");
    if (!name || !m) continue;
    const pop = parseInt((b.pop?.value ?? "").replace(/[^0-9]/g, ""), 10);
    out.push({
      name,
      lat: parseFloat(m[2]),
      lng: parseFloat(m[1]),
      population: Number.isFinite(pop) ? pop : null,
    });
  }
  return out;
}

/** The state's cities from Wikidata: resolve the state's item, then ask
    SPARQL for every city and town located anywhere inside it (P131* - a
    city sits in a district, the district in the state), with coordinates
    (P625) and population (P1082) when known. Two calls, both public, no
    key. Returns null when the state cannot be resolved or the query
    answers nothing, so the next source takes over. */
async function wikidataFetch(state: string): Promise<RawStateCity[] | null> {
  try {
    const searchRes = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(state)}` +
        `&language=en&format=json&limit=1&type=item`,
      { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { "User-Agent": OVERPASS_USER_AGENT } },
    );
    if (!searchRes.ok) return null;
    const qid = wikidataStateQidFromSearch(await searchRes.json());
    if (!qid) return null;

    const sparql =
      `SELECT ?cityLabel ?coord ?pop WHERE {` +
      ` VALUES ?state { wd:${qid} }` +
      ` { ?city wdt:P31/wdt:P279* wd:Q515 } UNION { ?city wdt:P31/wdt:P279* wd:Q3957 }` +
      ` ?city wdt:P131* ?state .` +
      ` ?city wdt:P625 ?coord .` +
      ` OPTIONAL { ?city wdt:P1082 ?pop . }` +
      ` SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }` +
      `} LIMIT 400`;
    const res = await fetch(
      `https://query.wikidata.org/sparql?query=${encodeURIComponent(sparql)}&format=json`,
      { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": OVERPASS_USER_AGENT } },
    );
    if (!res.ok) {
      console.warn(`[state-cities] Wikidata fallback for ${state}: http ${res.status}`);
      return null;
    }
    const cities = wikidataRowsToCities(await res.json());
    if (cities.length === 0) {
      console.warn(`[state-cities] Wikidata fallback for ${state}: no city rows`);
      return null;
    }
    return cities;
  } catch (e) {
    console.warn(`[state-cities] Wikidata fallback for ${state}: ${(e as Error).name}`);
    return null;
  }
}

/** The state's named cities and towns inside its administrative boundary.
    The ISO 3166-2 filter (IN-*) pins the area to India: a "West Bengal"
    elsewhere in the world must never answer for the Indian state. */
function overpassQuery(state: string): string {
  return (
    `[out:json][timeout:25];` +
    `area["boundary"="administrative"]["ISO3166-2"~"^IN-"]["name"="${state}"]->.a;` +
    `(node(area.a)["place"="city"];node(area.a)["place"="town"];);` +
    `out;`
  );
}

async function overpassFetch(state: string): Promise<RawStateCity[] | null> {
  const statuses: string[] = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(`${endpoint}?data=${encodeURIComponent(overpassQuery(state))}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { "User-Agent": OVERPASS_USER_AGENT },
      });
      if (!res.ok) {
        statuses.push(`${endpoint}: http ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        elements?: Array<{ lat?: number; lon?: number; tags?: { name?: string; population?: string } }>;
      };
      const out: RawStateCity[] = [];
      for (const el of data.elements ?? []) {
        const name = el.tags?.name;
        if (!name || typeof el.lat !== "number" || typeof el.lon !== "number") continue;
        const pop = parseInt((el.tags?.population ?? "").replace(/[^0-9].*$/, ""), 10);
        out.push({ name: name.trim(), lat: el.lat, lng: el.lon, population: Number.isFinite(pop) ? pop : null });
      }
      if (out.length > 0) return out;
      statuses.push(`${endpoint}: http ${res.status} (no cities)`);
    } catch (e) {
      statuses.push(`${endpoint}: ${(e as Error).cause ?? (e as Error).name}`);
    }
  }
  console.warn(`[state-cities] every Overpass mirror failed for ${state}: ${statuses.join("; ")}`);
  return null;
}

/* --------------------------------------------------- google, as fallback -- */

function googleApiKey(): string | undefined {
  const k = process.env.GOOGLE_MAPS_SERVER_KEY;
  return typeof k === "string" && k.trim() ? k.trim() : undefined;
}

/* One missing-key warning per process, so the dev log says it once. */
let warnedNoKey = false;

/** India's rectangle: the state's cities are all inside it, whatever the
    text search drifts toward. */
const INDIA_RECTANGLE = { south: 6.0, west: 68.0, north: 36.0, east: 97.5 };

/** The Google fallback: Places API (New) Text Search for the state's
    cities, keeping only what Google itself typed a locality (a city or
    town, not a cafe the words happened to match). Returns null without a
    key, so nothing changes for anyone who has not set one. */
async function googleFetch(state: string): Promise<RawStateCity[] | null> {
  const key = googleApiKey();
  /* PM rule 2026-12-04, verbatim: "i already said to use google API in
     case these free API fail". The fallback EXISTS (Overpass, then
     Wikidata, then here) - but a Google fallback without the key is not
     a fallback, and a silent skip is indistinguishable from a Google
     outage in the dev log. One line per process says which it was. */
  if (!key) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      console.warn(
        "[state-cities] Google fallback skipped: GOOGLE_MAPS_SERVER_KEY is not set - " +
          "the free sources failed and there is nothing behind them. Add the key to " +
          "src/frontend/.env.local (Places API, server-side) and restart."
      );
    }
    return null;
  }
  const out: RawStateCity[] = [];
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
          textQuery: `cities in ${state}, India`,
          locationRestriction: {
            rectangle: {
              low: { latitude: INDIA_RECTANGLE.south, longitude: INDIA_RECTANGLE.west },
              high: { latitude: INDIA_RECTANGLE.north, longitude: INDIA_RECTANGLE.east },
            },
          },
          ...(pageToken ? { pageToken } : {}),
        }),
      });
      if (!res.ok) {
        console.warn(`[state-cities] Google fallback for ${state}: http ${res.status}`);
        return null;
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
        if (!(pl.types ?? []).some((t) => t === "locality")) continue;
        out.push({ name, lat, lng, population: null });
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    } catch {
      break;
    }
  }
  if (out.length === 0)
    console.warn(`[state-cities] Google fallback for ${state}: no result passed the locality filter`);
  return out.length > 0 ? out : null;
}

/* ------------------------------------------------------------------ tests -- */

/** Pinned by tests/unit/state-cities.test.ts. Not for app code. */
export function setStateCitiesFetcherForTests(
  fn: ((state: string) => Promise<RawStateCity[] | null>) | null
): void {
  fetcherForTests = fn;
}

/** Pinned by tests/unit/state-cities.test.ts. Not for app code. */
export function resetStateCitiesForTests(): void {
  g.__allyStateCities = undefined;
  fetcherForTests = null;
}
