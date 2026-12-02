/* Google Geocoding — "find my location".

   The browser supplies a point once, on a tap (R-08). It is reverse-geocoded
   to a NEIGHBOURHOOD and the point is then dropped. The return type carries
   no coordinate, which is the control rather than a promise: there is no
   field here for a point to survive in (PRD 10.3, R-05).

   STUB resolves to the nearest seeded area, which is what the live call's
   `sublocality` result is matched against anyway. */

import * as seed from "../seed.ts";
import * as rules from "../rules.ts";
import type { GeocodingClient } from "./types.ts";

function nearestArea(point: { lat: number; lng: number }) {
  let best = seed.areas[0];
  let bestM = Infinity;
  for (const a of seed.areas) {
    const m = rules.metresBetween(point, a.centroid);
    if (m < bestM) { bestM = m; best = a; }
  }
  return best;
}

const stub: GeocodingClient = {
  async reverseToArea(point) {
    const a = nearestArea(point);
    return { areaId: a.id, areaName: a.name };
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

      const body = (await res.json()) as { results?: Array<{ formatted_address?: string; address_components?: Array<{ long_name?: string }> }> };
      const name = body.results?.[0]?.address_components?.[0]?.long_name ?? "";

      /* Matched against Ally's own areas: a sublocality Ally does not cover
         is not a place it can answer for, so it falls back to the nearest
         one it does. */
      const matched = seed.areas.find((a) => a.name.toLowerCase() === name.toLowerCase());
      const a = matched ?? nearestArea(point);
      return { areaId: a.id, areaName: a.name };
    },
  };
}

export function geocodingClient(): GeocodingClient {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : stub;
}
