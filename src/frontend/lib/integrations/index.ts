/* ===========================================================================
   The outside APIs curation depends on.

   One register, one client per API, one shape in both modes. A key in the
   environment is the whole difference between the stub and the live call —
   see docs/specs/external-integrations.md, which describes each HTTP call and
   is what these clients implement.

   EVERY HOST HERE IS ON THE EGRESS ALLOWLIST (external-integrations.md
   section 1). Adding a client whose host is not on that list is a review.

   Nothing in this layer decides anything. It fetches; lib/rules.ts filters;
   lib/taste.ts ranks; the writer writes the words around the facts. That
   separation is what makes "nothing is stated without a fetched source"
   enforceable rather than aspirational (PRD 13.2).
   =========================================================================== */

import type { CurationApi, IntegrationMode } from "./types.ts";
import { placesClient } from "./places.ts";
import { geocodingClient } from "./geocoding.ts";
import { routesClient } from "./routes.ts";
import { eventsClient } from "./events.ts";

export * from "./types.ts";
export {
  placesClient, qualitiesFromSummary, toGoogleTypes,
  setPlacesClientForTests, seedBackedPlacesStubForTests,
} from "./places.ts";
export {
  geocodingClient, matchAreaName,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
} from "./geocoding.ts";
export { routesClient } from "./routes.ts";
export {
  eventsClient, eventFromSearchResult,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "./events.ts";
export { PLACES_SOURCE_NAME, PLACES_ATTRIBUTION_URL } from "./places.ts";
export { EVENTS_SOURCE_NAME } from "./events.ts";

/**
 * The register. Everything curation reaches outside the machine for, what it
 * supplies, the key that enables it, and what the person sees without it.
 */
export const CURATION_APIS: CurationApi[] = [
  {
    id: "places.searchNearby",
    name: "Google Places — Nearby Search",
    host: "places.googleapis.com",
    envKey: "GOOGLE_MAPS_SERVER_KEY",
    supplies: "The candidate places near the area being searched, with rating, review count, price level and opening hours",
    sourceKind: "google_places",
    degradesTo: "Checked-content answers still work; picks say places cannot load right now (PRD 10.6)",
  },
  {
    id: "places.details",
    name: "Google Places — Place Details",
    host: "places.googleapis.com",
    envKey: "GOOGLE_MAPS_SERVER_KEY",
    supplies: "One place in full, including reviews, for the pick-details screen only — the costlier SKU tier",
    sourceKind: "google_places",
    degradesTo: "The pick still shows what the list call returned",
  },
  {
    id: "geocoding.reverse",
    name: "Google Geocoding — reverse to a neighbourhood",
    host: "maps.googleapis.com",
    envKey: "GOOGLE_MAPS_SERVER_KEY",
    supplies: "Turns a tapped location into an AREA. The point is used once and dropped (R-08, PRD 10.3)",
    sourceKind: "google_places",
    degradesTo: "The person picks their area from the list instead",
  },
  {
    id: "routes.matrix",
    name: "Google Routes — Compute Route Matrix",
    host: "routes.googleapis.com",
    envKey: "GOOGLE_MAPS_SERVER_KEY",
    supplies: "Travel time from the chosen area to each candidate, which is what ranking uses rather than distance alone (PRD 4.3)",
    sourceKind: "google_places",
    degradesTo: "Straight-line distance, and the pick is tagged so the Source popover says the time is an estimate",
  },
  {
    id: "events.search",
    name: "Brave Search — events this week",
    host: "api.search.brave.com",
    envKey: "BRAVE_SEARCH_API_KEY",
    supplies: "Events in the area for the next 7 days, each with a working booking link on the original site",
    sourceKind: "web_search",
    degradesTo: "The product runs with places only — the PRD's own documented fallback (PRD 5.7)",
  },
];

/** Which mode each API is in right now, for the dev banner and for a boot log. */
export function integrationModes(): IntegrationMode[] {
  const seen = new Set<string>();
  const out: IntegrationMode[] = [];
  for (const api of CURATION_APIS) {
    if (seen.has(api.envKey)) continue;
    seen.add(api.envKey);
    const live = Boolean(process.env[api.envKey]);
    out.push({
      id: api.envKey,
      mode: live ? "live" : "stub",
      reason: live
        ? `${api.envKey} is set, so the live call is used`
        : `${api.envKey} is unset, so NOTHING is fetched and NOTHING seeded is shown (PM rule 2026-12-03)`,
    });
  }
  return out;
}

/** True when every curation API has its key. Used only to label the build. */
export function curationIsLive(): boolean {
  return integrationModes().every((m) => m.mode === "live");
}

export const clients = {
  places: placesClient,
  geocoding: geocodingClient,
  routes: routesClient,
  events: eventsClient,
};
