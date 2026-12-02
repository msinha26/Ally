/* Google Places.

   LIVE  places.googleapis.com, behind GOOGLE_MAPS_SERVER_KEY, IP-restricted
         to the app server's egress addresses. The field mask is a COST
         control, not a convenience: the fields requested decide the SKU tier,
         which is why `reviews` is absent from the list call and present only
         in details (external-integrations.md section 2.1).

   STUB  the seeded places, filtered by the same radius and types, so the
         ranking above has something true to work against.

   Stored long-term: ONLY the place id (PRD 10.3). Nothing here writes. */

import * as seed from "../seed.ts";
import * as rules from "../rules.ts";
import type { PlaceResult, PlacesClient } from "./types.ts";

const LIST_FIELD_MASK = [
  "places.id", "places.displayName", "places.location", "places.rating",
  "places.userRatingCount", "places.currentOpeningHours", "places.priceLevel",
  "places.reviewSummary",
].join(",");

const DETAIL_FIELD_MASK = [
  "id", "displayName", "location", "rating", "userRatingCount",
  "regularOpeningHours", "currentOpeningHours", "priceLevel", "reviewSummary", "reviews",
].join(",");

export const PLACES_SOURCE_NAME = "Google Places";
export const PLACES_ATTRIBUTION_URL = "https://maps.google.com";

function fromSeed(googlePlaceId: string): PlaceResult | null {
  const pl = seed.places.find((p) => p.googlePlaceId === googlePlaceId);
  if (!pl) return null;
  return {
    id: pl.googlePlaceId,
    displayName: pl.name,
    location: seed.placePosition[pl.googlePlaceId],
    distanceM: pl.distanceM,
    rating: pl.rating,
    userRatingCount: pl.reviewCount,
    priceLevelMinor: pl.priceMinor,
    openingHours: pl.hours,
    reviewSummary: pl.reviewSummary,
    qualities: pl.qualities,
    categories: pl.categories,
  };
}

/* ------------------------------------------------------------------ stub --- */

const stub: PlacesClient = {
  async searchNearby({ centre, radiusM, includedTypes, maxResultCount }) {
    const places = seed.places
      .map((pl) => {
        const position = seed.placePosition[pl.googlePlaceId];
        return { pl, distanceM: Math.round(rules.metresBetween(centre, position)) };
      })
      /* The radius is a hard boundary, exactly as locationRestriction is. */
      .filter(({ distanceM }) => distanceM <= radiusM)
      .filter(({ pl }) =>
        includedTypes.length === 0 || pl.categories.some((c) => includedTypes.includes(c)))
      .sort((a, b) => a.distanceM - b.distanceM)
      .slice(0, maxResultCount)
      .map(({ pl, distanceM }) => ({ ...fromSeed(pl.googlePlaceId)!, distanceM }));

    return { places, sourceName: PLACES_SOURCE_NAME, attributionUrl: PLACES_ATTRIBUTION_URL };
  },

  async placeDetails(placeId) {
    return fromSeed(placeId);
  },
};

/* ------------------------------------------------------------------ live --- */

function live(key: string): PlacesClient {
  return {
    async searchNearby({ centre, radiusM, includedTypes, maxResultCount }) {
      const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": LIST_FIELD_MASK,
        },
        body: JSON.stringify({
          locationRestriction: { circle: { center: { latitude: centre.lat, longitude: centre.lng }, radius: radiusM } },
          includedTypes,
          maxResultCount,
        }),
      });
      if (!res.ok) throw new Error(`places:searchNearby ${res.status}`);
      const body = (await res.json()) as { places?: unknown[] };
      const places = (body.places ?? []).map((raw) => mapLivePlace(raw, centre));
      return { places, sourceName: PLACES_SOURCE_NAME, attributionUrl: PLACES_ATTRIBUTION_URL };
    },

    async placeDetails(placeId) {
      const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
        headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAIL_FIELD_MASK },
      });
      if (!res.ok) return null;
      return mapLivePlace(await res.json(), null);
    },
  };
}

/** Google's shape to ours. Anything missing stays null rather than becoming a
    default: a rating of 0 and "no rating" are different facts. */
function mapLivePlace(raw: unknown, centre: { lat: number; lng: number } | null): PlaceResult {
  const r = raw as Record<string, never>;
  const loc = (r.location ?? {}) as { latitude?: number; longitude?: number };
  const position = { lat: loc.latitude ?? 0, lng: loc.longitude ?? 0 };
  return {
    id: String(r.id ?? ""),
    displayName: String((r.displayName as { text?: string } | undefined)?.text ?? ""),
    location: position,
    distanceM: centre ? Math.round(rules.metresBetween(centre, position)) : 0,
    rating: typeof r.rating === "number" ? r.rating : null,
    userRatingCount: typeof r.userRatingCount === "number" ? r.userRatingCount : null,
    priceLevelMinor: null,
    openingHours: mapOpeningHours(r.currentOpeningHours ?? r.regularOpeningHours),
    reviewSummary: ((r.reviewSummary as { text?: { text?: string } } | undefined)?.text?.text) ?? null,
    qualities: [],
    categories: [],
  };
}

function mapOpeningHours(raw: unknown): Record<number, [string, string] | null> {
  const periods = (raw as { periods?: Array<Record<string, never>> } | undefined)?.periods ?? [];
  const out: Record<number, [string, string] | null> = { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
  for (const p of periods) {
    const open = p.open as unknown as { day?: number; hour?: number; minute?: number } | undefined;
    const close = p.close as unknown as { hour?: number; minute?: number } | undefined;
    if (open?.day === undefined) continue;
    const hhmm = (h?: number, m?: number) =>
      `${String(h ?? 0).padStart(2, "0")}:${String(m ?? 0).padStart(2, "0")}`;
    out[open.day] = [hhmm(open.hour, open.minute), hhmm(close?.hour, close?.minute)];
  }
  return out;
}

export function placesClient(): PlacesClient {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : stub;
}
