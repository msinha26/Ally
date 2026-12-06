/* Google Geocoding — "find my location".

   The browser supplies a point once, on a tap (R-08). It is reverse-geocoded
   to a NEIGHBOURHOOD and the point is then dropped. The return type carries
   no coordinate, which is the control rather than a promise: there is no
   field here for a point to survive in (PRD 10.3, R-05).

   STUB resolves to the nearest seeded area, which is what the live call's
   `sublocality` result is matched against anyway.

   Either way, NEAREST IS NOT NEAR. A point outside the city resolves to
   nothing and the caller is told, rather than being handed the closest
   Bengaluru centroid 800 km away — see lib/map.ts areaForPosition. */

import * as areas from "../areas.ts";
import { areaForPosition } from "../map.ts";
import type { GeocodingClient } from "./types.ts";

/**
 * Finds the Ally area named anywhere in a Geocoding response.
 *
 * Google orders components most-specific first, so for a point in Koramangala
 * the first component of the first result is "4th Block" — the sublocality
 * level 2 — and "Koramangala" sits one further in. Reading
 * `results[0].address_components[0]` therefore misses every area Ally knows,
 * silently, and falls back to the nearest centroid as if the call had failed.
 *
 * So: scan every component of every result, and take the first that names an
 * area Ally actually covers. Returns null when none do, which is a real
 * answer — an area Ally does not cover is not one it can answer for.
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
   CITY_RADIUS_M boundary) — with a key, Google's own answer is preferred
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

const stub: GeocodingClient = {
  async reverseToArea(point) {
    return resolve(point);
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
         resolves the point honestly — real areas, real centroids,
         never a seed. */
      const name = matchAreaName(await res.json());
      const a = name ? areas.areaByName(name) : undefined;
      if (a) return { areaId: a.id, areaName: a.name, outsideCity: false };
      return resolve(point);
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
};

export function geocodingClient(): GeocodingClient {
  if (geocodingClientForTests) return geocodingClientForTests;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : notConfigured;
}
