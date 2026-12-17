/* ===========================================================================
   What the locals map is allowed to know.

   external-integrations.md section 4:

     "The map receives only MapPin objects - helperId, areaCentroid, areaName,
      replied - so even a compromised browser session cannot learn a person's
      location from the map, because the page never had it."

   THE TYPE IS THE CONTROL. There is no field on a MapPin for a person's own
   position, so no careless wiring downstream can put one there, and a diff
   that adds one is visible as a change to this file (PRD 8.3, R-05).

   Pure functions, no I/O, no React: the browser component in
   components/GoogleAreaMap.tsx renders these and decides nothing.
   =========================================================================== */

import * as areas from "./areas.ts";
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
  /** The VIEWER's own contact state, not anybody's position: true when the
      viewer has already started a chat with this person, so the map can mark
      who has been reached. This is the person's own data, which is why it is
      allowed on a pin that must never carry anybody's location (PRD 8.3). */
  chatting?: boolean;
  /** The person's own pin, drawn as a ring rather than a tappable marker. */
  you?: boolean;
  /** Display name for the hover tooltip (PM 2026-12-16: hovering a local's
     pin shows who they are). Public profile name only - never anything
     finer than the neighbourhood, same as the pin itself. */
  label?: string;

  /* NO lat. NO lng. NO position, coords, address or anything else that could
     place a person more precisely than their neighbourhood. Adding one is a
     privacy review. */
}

export function mapPinFor(input: {
  id: string;
  area: Area;
  replied: boolean;
  you?: boolean;
  chatting?: boolean;
  label?: string;
}): MapPin {
  const pin: MapPin = {
    id: input.id,
    areaCentroid: { lat: input.area.centroid.lat, lng: input.area.centroid.lng },
    areaName: input.area.name,
    replied: input.replied,
  };
  if (input.you) pin.you = true;
  if (input.chatting) pin.chatting = true;
  if (input.label) pin.label = input.label;
  return pin;
}

export type MapsMode = "google" | "schematic";

/**
 * Which surface to render. The Maps JavaScript API when a browser key is
 * configured, and the hand-drawn schematic otherwise - the screen works
 * either way, because a missing key must degrade rather than blank the map
 * (PRD 10.6).
 */
export function mapsMode(browserKey: string | undefined): MapsMode {
  return (browserKey ?? "").trim().length > 0 ? "google" : "schematic";
}

/** Where the map opens, and how tightly. A neighbourhood, not a street. */
export const MAP_DEFAULT_ZOOM = 13;

/**
 * Where the back arrow on the locals map goes.
 *
 * Reaching it from Home - "Ask locals instead" - creates a request purely to
 * carry the question, so sending the person "back" to that request's answer
 * screen lands them somewhere they have never been. Back has to mean back.
 *
 * An allow-list of two, mapped to literal paths: anything unrecognised falls
 * through to the answer screen, so a crafted value can never become an open
 * redirect.
 */
export function backFromPeopleMap(from: string | undefined, requestId: string): string {
  /* From the chat list's Create flow, back goes to the (locked) question
     screen - the person can see what they said, not change it. */
  if (from === "home") return "/home";
  if (from === "chats") return `/chats/new?req=${requestId}`;
  return `/ask/${requestId}`;
}

/**
 * How far from a known neighbourhood a position can be and still count as
 * "in this city". Generous - Bengaluru is large, and the runtime area
 * list may name areas far from the checked content - but finite.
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
  /* The full runtime list of the city's areas, so a position anywhere in
     the city resolves to the area it is actually in. */
  let best: Area | null = null;
  let bestM = Infinity;
  for (const a of areas.areasSnapshot()) {
    const m = rules.metresBetween(point, a.centroid);
    if (m < bestM) { bestM = m; best = a; }
  }
  if (!best || bestM > CITY_RADIUS_M) return { area: null, outsideCity: true };
  return { area: best, outsideCity: false };
}

/**
 * Which pin the board selects when it first renders: the NEAREST, measured
 * from the searched area's centroid to each pin's area centroid, which is
 * the only position either side of that line ever has (PRD 8.3). So the first
 * thing the right pane shows is the person least far away, rather than
 * whoever the list happened to be ordered by.
 *
 * Distances tie by design - everyone in one area shares a centroid - and a
 * tie keeps the earlier index, so it is stable across renders.
 */
export function nearestPinIndex(
  pins: MapPin[],
  from: { lat: number; lng: number },
): number {
  let best = 0;
  let bestM = Infinity;
  pins.forEach((p, i) => {
    const m = rules.metresBetween(from, p.areaCentroid);
    if (m < bestM) { bestM = m; best = i; }
  });
  return pins.length === 0 ? -1 : best;
}
