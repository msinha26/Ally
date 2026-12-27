/* The contracts every outside API client satisfies, in BOTH modes.

   A stub and a live client implement the same interface, so swapping one for
   the other is a key in the environment, not a rewrite. That is the whole
   point of this layer: docs/specs/external-integrations.md describes the real
   HTTP calls, and these types are those calls' shapes.

   Nothing here imports from the AI layer, and nothing here decides anything:
   the clients fetch, the rules rank, the writer writes the words around the
   facts (ADR-0005, PRD 13.2). */

import type { SourceKind } from "../types";

/** One row for the egress allowlist and the API register. */
export interface CurationApi {
  id: string;
  name: string;
  host: string;
  /** The environment variable that turns the live client on. */
  envKey: string;
  /** What it supplies to curation, in one line. */
  supplies: string;
  /** The kind recorded in source_fetches for anything it returns. */
  sourceKind: SourceKind;
  /** What the person sees if this one is unavailable (PRD 10.6). */
  degradesTo: string;
}

export interface IntegrationMode {
  id: string;
  mode: "live" | "stub";
  reason: string;
}

/* ------------------------------------------------------------------ places -- */

export interface PlaceResult {
  id: string;
  displayName: string;
  location: { lat: number; lng: number };
  /** Metres from the centre the search was run from. */
  distanceM: number;
  rating: number | null;
  userRatingCount: number | null;
  priceLevelMinor: number | null;
  /** 0 = Sunday. [open, close] in 24h local time, or null when closed. */
  openingHours: Record<number, [string, string] | null>;
  reviewSummary: string | null;
  /** Ally's own record of what the place is like, used to build a reason. */
  qualities: string[];
  categories: string[];
}

export interface PlacesClient {
  /** POST https://places.googleapis.com/v1/places:searchNearby */
  searchNearby(args: {
    centre: { lat: number; lng: number };
    radiusM: number;
    includedTypes: string[];
    maxResultCount: number;
  }): Promise<{
    places: PlaceResult[];
    sourceName: string;
    attributionUrl: string;
    /** The call failed or was refused. Places could not load; the request
        must say so rather than showing nothing as if nothing fits
        (PRD 10.6). NEVER satisfied from the seed: presenting fixture data as
        a live result would be a false citation. */
    degraded: boolean;
  }>;

  /** GET https://places.googleapis.com/v1/places/{placeId} - the costlier tier,
      so it is called on pick details only, never for a list. */
  placeDetails(placeId: string): Promise<PlaceResult | null>;
}

/* --------------------------------------------------------------- geocoding -- */

export interface GeocodingClient {
  /**
   * GET maps/api/geocode/json?latlng=…&result_type=sublocality
   *
   * Returns an AREA. The point is used once and dropped - the return type has
   * no coordinate in it, which is the control (PRD 10.3, R-08).
   */
  reverseToArea(point: { lat: number; lng: number }): Promise<{
    areaId: string | null;
    areaName: string | null;
    /** The position is outside the city Ally covers. Saying so is the only
        honest answer: the alternative is curating Bengaluru for somebody in
        Mumbai without mentioning it. */
    outsideCity: boolean;
  }>;

  /**
   * GET maps/api/geocode/json?address=…
   *
   * A LANDMARK the person typed ("Tibet Road"), resolved to an area the
   * same way a position is. PM 2026-12-14: "When user entered landmark -
   * tibet road, AI must display the curated recommendation ... Currently,
   * no curation is fetched when user enters landmark." The landmark was a
   * caption and nothing else, so it moved nothing.
   *
   * Returns the AREA to curate for, and - since PM 2026-12-20 - the
   * landmark's own point, to search FROM. The area is what is stored; the
   * point is transient and the `point` field below carries the rule that
   * keeps it so. A typed landmark must not become a stored position any
   * more than a shared one does (PRD 10.3, R-08).
   */
  forwardToArea(text: string, cityName: string): Promise<{
    areaId: string | null;
    areaName: string | null;
    /** Nothing on the map answered to that name. */
    notFound: boolean;
    outsideCity: boolean;
    /** WHERE THE LANDMARK ACTUALLY IS - a TRANSIENT SEARCH ORIGIN, and
     *  nothing else.
     *
     *  PM 2026-12-20: curation must be built from what the API returns for
     *  the landmark the person typed. Resolving only to an area measured
     *  everything from that area's centroid, so two landmarks at opposite
     *  ends of one area gave identical curation.
     *
     *  The rule above is unchanged and binds every caller: this point must
     *  never be stored, never written into the user record or a request,
     *  never mirrored to the database, and never sent to the browser. It is
     *  resolved inside the build that uses it and discarded with it
     *  (PRD 10.3, R-05, R-08). null when nothing finer than the area is
     *  known - the caller then measures from the centroid, as before. */
    point?: { lat: number; lng: number } | null;
  }>;
}

/* ------------------------------------------------------------------ routes -- */

/** Travel time per mode, in seconds. Null means the API did not answer for
    that mode (e.g. WALK is refused across water); the UI then falls to the
    next mode rather than guessing. */
export interface TravelSeconds {
  walk: number | null;
  twoWheeler: number | null;
  car: number | null;
}

export interface RoutesClient {
  /** POST https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix
      One call per mode: WALK, TWO_WHEELER and DRIVE, because a time without
      its mode is not useful in a city where the three differ by a factor. */
  travelTimes(args: {
    origin: { lat: number; lng: number };
    destinations: Array<{ id: string; lat: number; lng: number; straightLineM: number }>;
  }): Promise<{
    results: Array<{ id: string; seconds: TravelSeconds }>;
    /** True when this fell back to straight-line distance. The pick is then
        tagged so the Source popover says the time is an estimate. */
    estimated: boolean;
  }>;
}

/* ------------------------------------------------------------------ events -- */

export interface EventResult {
  title: string;
  startsAt: string;
  placeName: string;
  /** Required. An event without a working booking link is dropped. */
  bookingUrl: string;
}

export interface EventsClient {
  /** GET https://api.search.brave.com/res/v1/web/search */
  search(args: { areaName: string; lookaheadDays: number; /** PM 2026-12-27: the person's likes, folded into the query. */ prefs?: string[] }): Promise<{
    events: EventResult[];
    sourceName: string;
  }>;
}


/** Forward geocoding, for one question only: can this office or college be
 *  found on the map? Returns NO coordinate - there is no field for one -
 *  because nothing may persist a point (R-05, PRD 10.3). */
export interface AddressClient {
  find(args: { text: string; cityName: string }): Promise<{ found: boolean }>;
}
