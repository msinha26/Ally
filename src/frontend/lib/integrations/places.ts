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
  "places.reviewSummary", "places.types", "places.primaryType",
].join(",");

const DETAIL_FIELD_MASK = [
  "id", "displayName", "location", "rating", "userRatingCount",
  "regularOpeningHours", "currentOpeningHours", "priceLevel", "reviewSummary", "reviews",
  "types", "primaryType",
].join(",");

/**
 * Ally's category vocabulary, translated to Google place types.
 *
 * These are NOT the same language. Ally says "late night" and "bookshop";
 * Google's types table has `bar` and `book_store`, and answers 400 - the
 * whole call, not just that type - for anything not in its table. A space in
 * a type name is enough to fail the request.
 *
 * An unknown category is DROPPED rather than sent: a request that fails
 * entirely is worse than one that searches a little less widely.
 */
const GOOGLE_TYPE: Record<string, string[]> = {
  cafe: ["cafe"],
  coffee: ["cafe"],
  restaurant: ["restaurant"],
  "late night": ["bar"],
  bar: ["bar"],
  park: ["park"],
  gym: ["gym"],
  library: ["library"],
  bookshop: ["book_store"],
  /* PM 2026-12-16: "if grocery is essential, why is D-Mart not? D-Mart
     provides grocery." Google types D-Mart as department_store /
     shopping_mall, which mapped to "store"/"mall" (explore). A department
     store IS a grocery source, so it is fetched as grocery here; the name
     check in rules.ts is the second net for chains typed only as a mall. */
  grocery: ["grocery_store", "supermarket", "department_store"],
  pharmacy: ["pharmacy"],
  /* PM 2026-12-16: health - "hospitals, clinics, health related stores,
     mental health related centers" - is ESSENTIAL ("provides health,
     treatment, cure and physical/mental well being"). Dentist had no word in
     the vocabulary; mental-health centers arrive typed as doctor or
     medical_lab and so map to clinic below. "dentist" is a valid type in
     both Places API generations (checked like the rest). */
  dentist: ["dentist"],
  salon: ["hair_salon", "beauty_salon"],
  transport: ["transit_station", "bus_station", "train_station", "subway_station"],
  /* PM 2026-12-20, naming more of what counts as essential: "stationary
     shops too, Bank ATM, park too". Money you can reach is a basic need
     the same way medicine is; both types are Places' own. */
  bank: ["bank", "atm"],
  /* PM 2026-12-14, naming the two lists outright: essentials are
     "STORS, HOSPITALS, CLINICS, PARK, SCHOOLS, COLLEGES, SALON" and
     non-essentials "MALLS, CAFES, EATERIES ETS". Six of those had no
     word in Ally's vocabulary at all, so they could never be asked
     for however the question was phrased. */
  store: ["store", "department_store", "convenience_store"],
  /* Clothes are a basic need in the PM's own definition of essential
     (2026-12-14); there was no word for them. */
  clothing: ["clothing_store", "shoe_store"],
  hospital: ["hospital"],
  clinic: ["doctor", "medical_lab"],
  school: ["primary_school", "school", "secondary_school"],
  college: ["university"],
  mall: ["shopping_mall"],
  eatery: ["restaurant", "meal_takeaway"],
  /* PM 2026-12-14: "IF USER MOVED IN WITH PET SUCH AS DOG OR CAT OR
     BIRDS, THE CURATION RECOMMENDATION SHOULD INCLUDE PET RELATED
     STORES, CLINICS OR PLACES ... SIMILARLY IF USER MOVED WITH GRAND
     PARENTS THEN ... SOMETHING RELEVANT FOR OLDER PEOPLE." Every type
     below was checked against the live Places API first - one type
     outside Google's table fails the WHOLE call, and
     assisted_living_facility, the obvious candidate, is rejected. */
  "pet store": ["pet_store"],
  vet: ["veterinary_care"],
  "dog park": ["dog_park"],
  physio: ["physiotherapist"],
  playground: ["playground"],
  /* PM 2026-12-14: "EVEN IF THEY HAVE MOVED WITH KIDS, INCLUDE
     RECOMMENDATION RELEVANT FOR KIDS TOO." Checked live, like the rest. */
  "kids outing": ["amusement_park", "zoo"],
  "toy store": ["toy_store"],
  "ice cream": ["ice_cream_shop"],
  /* PM 2026-12-14: "if the user said that I like to paint, then we can
     suggest painting schools. If the user likes dancing, we can suggest
     dancing centers. If the user says that she's religious or she's
     spiritual or she does meditation, then maybe we can recommend Shri
     Shri Art of Living Center ... if the user says, I like coffee, I
     like green tea, then ... cafes where she can find matcha."
     Checked live: gurdwara, meditation_center and music_school are NOT
     in Google's table and would fail the whole call. */
  art: ["art_gallery", "art_studio"],
  dance: ["dance_hall", "performing_arts_theater"],
  music: ["performing_arts_theater", "cultural_center"],
  "yoga or meditation": ["yoga_studio", "community_center"],
  "place of worship": ["hindu_temple", "church", "mosque"],
  "tea house": ["tea_house"],
  swimming: ["swimming_pool"],
  outdoors: ["hiking_area", "garden"],
  sport: ["sports_complex", "athletic_field"],
  cinema: ["movie_theater"],
  "cultural centre": ["cultural_center"],
};

/** Every category name Ally knows, so a Google type can be read back to
 *  the words the rules are written in (PM 2026-12-14, the reason line). */
export const ALLY_CATEGORIES: string[] = Object.keys(GOOGLE_TYPE);

export function toGoogleTypes(categories: string[]): string[] {
  const out: string[] = [];
  for (const c of categories) {
    for (const t of GOOGLE_TYPE[c.trim().toLowerCase()] ?? []) {
      if (!out.includes(t)) out.push(t);
    }
  }
  return out;
}

/**
 * What a place is like, read from GOOGLE'S OWN review summary.
 *
 * Ally's editorial records (`allyQualitiesFor`) cover its own content only.
 * For a real place it has never seen, the summary Google returns is the one
 * grounded description available - it is fetched, it is recorded in the
 * grounding ledger, and it is shown verbatim in the Source popover. Reading
 * "quiet spot" out of it is traceable to that source; deciding a place is
 * quiet without one would not be (PRD 13.2).
 *
 * Deliberately a small vocabulary with no overlap: a summary that says
 * nothing about character yields NOTHING, and the card then says only what
 * can be sourced.
 */
const SUMMARY_QUALITY: Array<[RegExp, string]> = [
  [/\b(quiet|calm|peaceful|serene|relaxing|tranquil)\b/i, "quiet"],
  [/\b(lively|buzzing|bustling|vibrant|busy|crowded)\b/i, "lively"],
  [/\b(outdoors?|gardens?|terraces?|rooftops?|al fresco|courtyards?)\b/i, "outdoor"],
  [/\b(laptops?|work(ing)?|wifi|wi-fi|co-?working)\b/i, "space to work"],
  [/\b(late|midnight|after hours)\b/i, "open late"],
  [/\b(breakfast|early morning|opens early)\b/i, "early"],
  [/\b(coffee|espresso|brew|filter coffee)\b/i, "good coffee"],
  [/\b(books?|reading|library)\b/i, "books to borrow"],
  [/\b(green|parks?|trees?|lakes?)\b/i, "green"],
];

export function qualitiesFromSummary(summary: string | null | undefined): string[] {
  if (!summary) return [];
  const out: string[] = [];
  for (const [re, quality] of SUMMARY_QUALITY) {
    if (re.test(summary) && !out.includes(quality)) out.push(quality);
  }
  /* "quiet" and "lively" are contradictory; a summary mentioning both is
     describing different times of day, and Ally should claim neither. */
  if (out.includes("quiet") && out.includes("lively")) {
    return out.filter((q) => q !== "quiet" && q !== "lively");
  }
  return out;
}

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

/* PM rule 2026-12-03: NO SEEDED DATA is shown to a person as real. The
   seed-backed client below is a TEST FIXTURE, injected explicitly by the
   suites that need deterministic places; it is never reachable in
   production. What a person sees is the live Google call, and when the
   key is absent the honest answer is an empty, degraded result - never
   a fake place pretending to be Google's. */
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

    return { places, sourceName: PLACES_SOURCE_NAME, attributionUrl: PLACES_ATTRIBUTION_URL, degraded: false };
  },

  async placeDetails(placeId) {
    return fromSeed(placeId);
  },
};

/* ------------------------------------------------------------------ live --- */

function live(key: string): PlacesClient {
  return {
    async searchNearby({ centre, radiusM, includedTypes, maxResultCount }) {
      const empty = {
        places: [] as PlaceResult[],
        sourceName: PLACES_SOURCE_NAME,
        attributionUrl: PLACES_ATTRIBUTION_URL,
        degraded: true,
      };
      try {
        const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": LIST_FIELD_MASK,
          },
          body: JSON.stringify({
            locationRestriction: {
              circle: { center: { latitude: centre.lat, longitude: centre.lng }, radius: radiusM },
            },
            /* Ally's vocabulary is not Google's. An empty list after mapping
               means "no type filter", which searches wider - better than a
               request Google refuses outright. */
            includedTypes: toGoogleTypes(includedTypes),
            maxResultCount,
          }),
        });
        /* Degrades, never throws: a maps outage must not take down a screen
           whose checked-content half still works (PRD 10.6). */
        if (!res.ok) return empty;

        const body = (await res.json()) as { places?: unknown[] };
        const places = (body.places ?? []).map((raw) => mapLivePlace(raw, centre));
        return { places, sourceName: PLACES_SOURCE_NAME, attributionUrl: PLACES_ATTRIBUTION_URL, degraded: false };
      } catch {
        return empty;
      }
    },

    async placeDetails(placeId) {
      try {
        const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
          headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAIL_FIELD_MASK },
        });
        if (!res.ok) return null;
        return mapLivePlace(await res.json(), null);
      } catch {
        return null;
      }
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
    qualities: qualitiesFromSummary(
      ((r.reviewSummary as { text?: { text?: string } } | undefined)?.text?.text) ?? null,
    ),
    /* Google's own types, so category signals work on live data too. */
    categories: Array.isArray(r.types) ? (r.types as string[]) : [],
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

/** The client a test injected, so the suites have deterministic places
 *  without the product ever shipping them. */
let placesClientForTests: PlacesClient | null = null;
export function setPlacesClientForTests(c: PlacesClient | null): void {
  placesClientForTests = c;
}

/** The seed-backed fixtures, for tests to inject. Not reachable in
 *  production: placesClient() serves this ONLY when a test set it. */
export const seedBackedPlacesStubForTests: PlacesClient = stub;

/** No key: nothing is fetched and nothing is faked (PM rule
 *  2026-12-03). The screen says places cannot load right now. */
const notConfigured: PlacesClient = {
  async searchNearby() {
    return {
      places: [] as PlaceResult[],
      sourceName: PLACES_SOURCE_NAME,
      attributionUrl: PLACES_ATTRIBUTION_URL,
      degraded: true,
    };
  },
  async placeDetails() {
    return null;
  },
};

export function placesClient(): PlacesClient {
  if (placesClientForTests) return placesClientForTests;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : notConfigured;
}
