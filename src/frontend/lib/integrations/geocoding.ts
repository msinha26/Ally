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

import * as seed from "../seed.ts";
import * as areas from "../areas.ts";
import { areaForPosition } from "../map.ts";
import type { GeocodingClient } from "./types.ts";

function nearestArea(point: { lat: number; lng: number }) {
  return areaForPosition(point).area;
}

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

const stub: GeocodingClient = {
  async reverseToArea(point) {
    const a = nearestArea(point);
    if (!a) return { areaId: null, areaName: null, outsideCity: true };
    return { areaId: a.id, areaName: a.name, outsideCity: false };
  },
};

function live(key: string): GeocodingClient {
  return {
    async reverseToArea(point) {
      const url =
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${point.lat},${point.lng}` +
        `&result_type=sublocality&key=${encodeURIComponent(key)}`;
      const res = await fetch(url);
      if (!res.ok) return stub.reverseToArea(point);

      /* Matched against Ally's own areas across every component Google
         returns. An area Ally does not cover is not one it can answer for,
         so it falls back to the nearest one it does. */
      const name = matchAreaName(await res.json());
      const a = (name ? areas.areaByName(name) : undefined) ?? nearestArea(point);
      if (!a) return { areaId: null, areaName: null, outsideCity: true };
      return { areaId: a.id, areaName: a.name, outsideCity: false };
    },
  };
}

export function geocodingClient(): GeocodingClient {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : stub;
}
