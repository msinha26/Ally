/* Google Geocoding - "find my location".

   The browser supplies a point once, on a tap (R-08). It is reverse-geocoded
   to a NEIGHBOURHOOD and the point is then dropped. The return type carries
   no coordinate, which is the control rather than a promise: there is no
   field here for a point to survive in (PRD 10.3, R-05).

   STUB resolves to the nearest seeded area, which is what the live call's
   `sublocality` result is matched against anyway.

   Either way, NEAREST IS NOT NEAR. A point outside the city resolves to
   nothing and the caller is told, rather than being handed the closest
   Bengaluru centroid 800 km away - see lib/map.ts areaForPosition. */

import * as areas from "../areas.ts";
import { areaForPosition } from "../map.ts";
import { nominatimSearchFirst } from "../nominatim.ts";
import type { GeocodingClient } from "./types.ts";

/**
 * Finds the Ally area named anywhere in a Geocoding response.
 *
 * Google orders components most-specific first, so for a point in Koramangala
 * the first component of the first result is "4th Block" - the sublocality
 * level 2 - and "Koramangala" sits one further in. Reading
 * `results[0].address_components[0]` therefore misses every area Ally knows,
 * silently, and falls back to the nearest centroid as if the call had failed.
 *
 * So: scan every component of every result, and take the first that names an
 * area Ally actually covers. Returns null when none do, which is a real
 * answer - an area Ally does not cover is not one it can answer for.
 */
export function matchAreaName(body: unknown): string | null {
  const results = (body as { results?: Array<{ address_components?: Array<{ long_name?: string }> }> })?.results ?? [];
  const known = new Map(areas.areasSnapshot().map((a) => [a.name.trim().toLowerCase(), a.name]));
  for (const r of results) {
    for (const c of r.address_components ?? []) {
      const hit = known.get((c.long_name ?? "").trim().toLowerCase());
      if (hit) return hit;
    }
  }
  return null;
}

/* PM rule 2026-12-03 ("Find my location must work"): every client resolves
   a point against the city's RUNTIME areas (live list, real centroids,
   CITY_RADIUS_M boundary) - with a key, Google's own answer is preferred
   and the nearest runtime area is the fallback; without one, the nearest
   runtime area IS the answer, because the runtime list is real data, not
   a seed. */
/* Synchronous: it reads the warm runtime area list, it does not fetch.
   It was annotated as returning a Promise while returning plain objects,
   so every `return { areaId ... }` here was type-checked against
   Promise<...>. Callers are all inside async functions, which is why it
   worked at run time. */
function resolve(point: { lat: number; lng: number }): {
  areaId: string | null;
  areaName: string | null;
  outsideCity: boolean;
} {
  const r = areaForPosition(point);
  if (!r.area) return { areaId: null, areaName: null, outsideCity: true };
  return { areaId: r.area.id, areaName: r.area.name, outsideCity: false };
}


/* A LANDMARK the person typed, resolved to one of the city's areas.
   PM 2026-12-14: "When user entered landmark - tibet road, AI must
   display the curated recommendation by analysing user information
   (profile, likes, etc) and list of AREAS, events etc fetched by the
   API for the landmark. Currently, no curation is fetched when user
   enters landmark."

   WITHOUT A KEY there is still an honest answer, and it is not a
   coordinate: the typed text is matched against the city's own runtime
   area names. "Tibet Road, Gangtok" does not name an area, so it
   resolves to nothing and the screen says so - which is the truth, not
   a silent empty rail. With a key, Google places the landmark and the
   point is used once to find the area and then dropped. */
function byName(text: string): { areaId: string; areaName: string } | null {
  const t = text.trim().toLowerCase();
  if (t.length < 3) return null;
  const list = areas.areasSnapshot();
  /* The longest area name contained in the text wins, so "near HSR
     Layout 5th sector" resolves to HSR Layout rather than to a shorter
     name that happens to appear inside it. */
  let best: { areaId: string; areaName: string; len: number } | null = null;
  for (const a of list) {
    const n = a.name.trim().toLowerCase();
    if (n.length >= 3 && t.includes(n) && (!best || n.length > best.len))
      best = { areaId: a.id, areaName: a.name, len: n.length };
  }
  return best ? { areaId: best.areaId, areaName: best.areaName } : null;
}

/* A LANDMARK MUST BE MORE SPECIFIC THAN THE CITY ITSELF.
   Found 2026-12-14 while checking the live key: asked for "a place that
   does not exist zzqq, Gangtok, India" Google answers OK - with
   "Gangtok, Sikkim, India", partial_match true, types [locality,
   political]. It had quietly fallen back to the city in the query. Taken
   at face value that curates a real neighbourhood for a typo, and tells
   the person Ally found their landmark. A real one looks nothing like
   it: "Tibet Rd", partial_match false, types [route].

   So a partial match is refused, and so is a result that is only a city
   or a region - the two ways Google says "I could not find that, here is
   roughly where you asked". */
const TOO_BROAD = new Set([
  "locality", "political", "country", "postal_code",
  "administrative_area_level_1", "administrative_area_level_2",
  "administrative_area_level_3", "continent",
]);

export function isRealLandmark(body: unknown): boolean {
  const r0 = (body as { results?: Array<{ partial_match?: boolean; types?: string[] }> })?.results?.[0];
  if (!r0) return false;
  const types = r0.types ?? [];
  const specific = types.length > 0 && types.some((t) => !TOO_BROAD.has(t));
  /* PM report 2026-12-27: "Smruti Stambh" in Anand curated NOTHING.
     Measured against the live Google API, the answer for it is:
       status OK, partial_match TRUE, types [premise, street_address],
       location 22.5397,72.9725 - a real point inside Anand
     and Nominatim, the fallback, returns ZERO results for it. So the
     blanket refusal of a partial match was the whole of the bug: a real
     place two kilometres from the city centre was thrown away, areaId
     came back null, and searchAreaId() answers "" for a landmark with no
     area - which is no curation at all.

     The refusal is still right for what it was written for: Google
     answering a locality or a region, which is its way of saying "I could
     not find that, here is roughly where you asked". That case is already
     described by the TYPES. A partial match whose types are SPECIFIC - a
     premise, a street address, a point of interest - is a real place near
     what was typed, and curating from it beats curating from nowhere. The
     person's own words stay in the box and the dropdown still shows
     nothing chosen, so Ally never claims it found the exact landmark. */
  /* Both cases answer the same thing now, and that IS the fix: whether
     Google called the match partial no longer decides this - the TYPES do. */
  return specific;
}

/** The point Google answers with, used once and dropped. */
function pointOf(body: unknown): { lat: number; lng: number } | null {
  const loc = (body as { results?: Array<{ geometry?: { location?: { lat?: number; lng?: number } } }> })
    ?.results?.[0]?.geometry?.location;
  return typeof loc?.lat === "number" && typeof loc?.lng === "number"
    ? { lat: loc.lat, lng: loc.lng }
    : null;
}

function forwardWithoutKey(text: string) {
  const hit = byName(text);
  /* Matched by NAME, so the only point here is the area's own centroid -
     which is what the caller already falls back to. Saying `point: null` is
     the honest answer; passing the centroid off as a landmark's position
     would be a finer claim than this path can make. */
  return hit
    ? { areaId: hit.areaId, areaName: hit.areaName, notFound: false, outsideCity: false, point: null }
    : { areaId: null, areaName: null, notFound: true, outsideCity: false, point: null };
}

/* Keyless geocoding of a landmark via Nominatim, tried with the city and
   once more without it (a short landmark like "ISKON" plus a city name can
   miss while the plain place query lands). Used by the keyless client AND
   as the fallback of the keyed client - PM 2026-12-16: "no curation when
   user entered ISKON in landmark" happened because the Google path
   declared ZERO_RESULTS/not-a-landmark without ever asking Nominatim. */
async function forwardViaNominatim(text: string, cityName?: string) {
  const queries = [
    [text, cityName, "India"].filter(Boolean).join(", "),
    [text, "India"].filter(Boolean).join(", "),
  ];
  for (const q of queries) {
    const point = await nominatimSearchFirst(q);
    if (point) {
      const r = resolve(point);
      return {
        areaId: r.areaId, areaName: r.areaName,
        notFound: !r.areaId, outsideCity: r.outsideCity,
        /* The landmark's own position, for the search origin only. */
        point,
      };
    }
  }
  return { areaId: null, areaName: null, notFound: true, outsideCity: false };
}

const stub: GeocodingClient = {
  async reverseToArea(point) {
    return resolve(point);
  },
  async forwardToArea(text) {
    return forwardWithoutKey(text);
  },
};

function live(key: string): GeocodingClient {
  return {
    async reverseToArea(point) {
      const url =
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${point.lat},${point.lng}` +
        `&result_type=sublocality&key=${encodeURIComponent(key)}`;
      const res = await fetch(url);
      /* Google down, key refused, or the Geocoding API not enabled on the
         key: the nearest RUNTIME area answers instead, so a tap on
         "Find my location" still works (PM rule 2026-12-03). */
      if (!res.ok) return resolve(point);

      /* Matched against Ally's own areas across every component Google
         returns. Google's named area wins when Ally covers it; when
         Google names nothing Ally knows, the nearest runtime area
         resolves the point honestly - real areas, real centroids,
         never a seed. */
      const name = matchAreaName(await res.json());
      const a = name ? areas.areaByName(name) : undefined;
      if (a) return { areaId: a.id, areaName: a.name, outsideCity: false };
      return resolve(point);
    },

    async forwardToArea(text, cityName) {
      const q = [text, cityName, "India"].filter(Boolean).join(", ");
      const url = "https://maps.googleapis.com/maps/api/geocode/json"
        + `?address=${encodeURIComponent(q)}&region=in&key=${encodeURIComponent(key)}`;
      let body: unknown;
      try {
        const res = await fetch(url);
        /* Google down, key refused, quota: not the person's fault - the
           keyless geocoder answers rather than telling them their landmark
           does not exist. */
        if (!res.ok) return forwardViaNominatim(text, cityName);
        body = await res.json();
      } catch {
        return forwardViaNominatim(text, cityName);
      }
      const status = (body as { status?: string }).status;
      /* ZERO_RESULTS for a short landmark like "ISKON" is not proof the
         place does not exist: ask Nominatim before saying so. */
      if (status === "ZERO_RESULTS") return forwardViaNominatim(text, cityName);
      if (status !== "OK") return forwardViaNominatim(text, cityName);
      /* OK, but only because Google fell back to the city in the query. */
      if (!isRealLandmark(body)) return forwardViaNominatim(text, cityName);

      /* Google's own named area first, when Ally covers it. */
      const name = matchAreaName(body);
      const a = name ? areas.areaByName(name) : undefined;
      /* Even when Google named an area Ally covers, the response still
         carries where the LANDMARK is - and that is the search origin. */
      if (a) {
        return {
          areaId: a.id, areaName: a.name, notFound: false, outsideCity: false,
          point: pointOf(body),
        };
      }

      /* Otherwise the point, used once to find the nearest area Ally
         covers, and then dropped - it is never returned or stored. */
      const point = pointOf(body);
      if (!point) return forwardViaNominatim(text, cityName);
      const r = resolve(point);
      return {
        areaId: r.areaId, areaName: r.areaName,
        notFound: false, outsideCity: r.outsideCity,
        point,
      };
    },
  };
}

/** The client a test injected, so the suites have deterministic areas
 *  without the product ever shipping them. */
let geocodingClientForTests: GeocodingClient | null = null;
export function setGeocodingClientForTests(c: GeocodingClient | null): void {
  geocodingClientForTests = c;
}

/** The seed-backed fixtures, for tests to inject. */
export const seedBackedGeocodingStubForTests: GeocodingClient = stub;

/** No key: the nearest RUNTIME area answers. The runtime list is the
 *  city's real areas now (PM rule 2026-12-03: no test data), so a shared
 *  position resolves to a real neighbourhood without any key at all. */
const notConfigured: GeocodingClient = {
  async reverseToArea(point) {
    return resolve(point);
  },
  async forwardToArea(text, cityName) {
    /* By name first (deterministic, no network). A landmark that names no
       known area - "Iskcon Vijayawada" - is then GEOCODED keylessly via
       Nominatim (PM 2026-12-16: curation must run on the landmark the person
       entered, and that cannot depend on a Google key) and resolved to the
       nearest runtime area; the point is used once and dropped. */
    const hit = forwardWithoutKey(text);
    if (hit.areaId) return hit;
    return forwardViaNominatim(text, cityName);
  },
};

export function geocodingClient(): GeocodingClient {
  if (geocodingClientForTests) return geocodingClientForTests;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : notConfigured;
}
