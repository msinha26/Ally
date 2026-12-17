/* Nominatim - OpenStreetMap's public geocoder, NO KEY, used as the
   keyless fallback behind every Google geocoding call in the app.

   Why it exists: a city like Along, Arunachal Pradesh is in the bundled
   LGD list by NAME only, and every path that needs its position (the
   /api/areas bbox, registerLiveCity, the typed-area pin) used to depend
   on GOOGLE_MAPS_SERVER_KEY alone. A missing or misplaced key then meant
   the city could not be placed at all and its area dropdown stayed
   honestly empty - which is the correct answer for an unknown city, but
   not for a real one the bundled list already names (PM report
   2026-12-15: "Fix why no area is displayed for Along?").

   Nominatim is the same OpenStreetMap ecosystem the area fetch already
   queries (Overpass), so "no Google key" no longer means "no map data":
   the city's position, a typed area's centroid and an anchor address can
   all be placed without any billed key.

   Its usage policy asks for a meaningful User-Agent and a low rate; every
   call here is one-off (a city the person actually picked), never a loop. */

import { OVERPASS_USER_AGENT } from "./areas.ts";

export interface NominatimHit {
  lat: number;
  lng: number;
  displayName: string;
}

/* Tests inject a fetcher so no test touches the network. */
let fetcherForTests: ((query: string) => Promise<NominatimHit | null>) | null = null;

export function setNominatimFetcherForTests(
  f: ((query: string) => Promise<NominatimHit | null>) | null,
): void {
  fetcherForTests = f;
}

/** The first place Nominatim answers for the query, or null. */
export async function nominatimSearchFirst(
  query: string,
  timeoutMs = 10_000,
): Promise<NominatimHit | null> {
  const q = query.trim();
  if (!q) return null;
  if (fetcherForTests) {
    try {
      return await fetcherForTests(q);
    } catch {
      return null;
    }
  }
  try {
    const url =
      "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=0&q=" +
      encodeURIComponent(q);
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        /* Nominatim's policy refuses requests without an identifying UA. */
        "User-Agent": OVERPASS_USER_AGENT,
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    /* Nominatim answers 200 with an HTML error page when it is unhappy
       (throttled, blocked UA); the content type is checked, not just ok. */
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("application/json")) return null;
    const rows = (await res.json()) as Array<{
      lat?: string; lon?: string; display_name?: string;
    }>;
    const r = Array.isArray(rows) ? rows[0] : undefined;
    const lat = typeof r?.lat === "string" ? Number(r.lat) : NaN;
    const lng = typeof r?.lon === "string" ? Number(r.lon) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, displayName: r?.display_name ?? q };
  } catch {
    return null;
  }
}
