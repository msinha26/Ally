/* ===========================================================================
   What the locals map is allowed to know.

   external-integrations.md section 4:

     "The map receives only MapPin objects — helperId, areaCentroid, areaName,
      replied — so even a compromised browser session cannot learn a person's
      location from the map, because the page never had it."

   THE TYPE IS THE CONTROL. There is no field on a MapPin for a person's own
   position, so no careless wiring downstream can put one there, and a diff
   that adds one is visible as a change to this file (PRD 8.3, R-05).

   Pure functions, no I/O, no React: the browser component in
   components/GoogleAreaMap.tsx renders these and decides nothing.
   =========================================================================== */

import * as seed from "./seed.ts";
import * as rules from "./rules.ts";
import type { Area } from "./types";

/** Everything the map ever receives about one pin. */
export interface MapPin {
  /** A helper's id, or "you". Never anything else. */
  id: string;
  /** The AREA's centroid. Several people in one area share it, by design. */
  areaCentroid: { lat: number; lng: number };
  areaName: string;
  replied: boolean;
  /** The person's own pin, drawn as a ring rather than a tappable marker. */
  you?: boolean;

  /* NO lat. NO lng. NO position, coords, address or anything else that could
     place a person more precisely than their neighbourhood. Adding one is a
     privacy review. */
}

export function mapPinFor(input: {
  id: string;
  area: Area;
  replied: boolean;
  you?: boolean;
}): MapPin {
  const pin: MapPin = {
    id: input.id,
    areaCentroid: { lat: input.area.centroid.lat, lng: input.area.centroid.lng },
    areaName: input.area.name,
    replied: input.replied,
  };
  if (input.you) pin.you = true;
  return pin;
}

export type MapsMode = "google" | "schematic";

/**
 * Which surface to render. The Maps JavaScript API when a browser key is
 * configured, and the hand-drawn schematic otherwise — the screen works
 * either way, because a missing key must degrade rather than blank the map
 * (PRD 10.6).
 */
export function mapsMode(browserKey: string | undefined): MapsMode {
  return (browserKey ?? "").trim().length > 0 ? "google" : "schematic";
}

/** Where the map opens, and how tightly. A neighbourhood, not a street. */
export const MAP_DEFAULT_ZOOM = 13;

/**
 * How far from a known neighbourhood a position can be and still count as
 * "in this city". Generous — Bengaluru is large and Ally seeds only nine
 * areas — but finite.
 */
export const CITY_RADIUS_M = 40_000;

/**
 * Which area a position belongs to, or an honest "not here".
 *
 * Found with live data: geocoding a Mumbai point returned Yelahanka, the
 * nearest Bengaluru centroid 840 km away, and Ally would have gone on to
 * curate Bengaluru cafés for someone standing in Mumbai without ever saying
 * so. Nearest is not the same as near, and a city Ally has not launched in
 * is a thing it should admit rather than approximate.
 */
export function areaForPosition(point: { lat: number; lng: number }): {
  area: Area | null;
  outsideCity: boolean;
} {
  let best: Area | null = null;
  let bestM = Infinity;
  for (const a of seed.areas) {
    const m = rules.metresBetween(point, a.centroid);
    if (m < bestM) { bestM = m; best = a; }
  }
  if (!best || bestM > CITY_RADIUS_M) return { area: null, outsideCity: true };
  return { area: best, outsideCity: false };
}
