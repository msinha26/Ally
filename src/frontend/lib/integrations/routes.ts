/* Google Routes — travel time, not just distance.

   PRD 4.3 ranks on travel time from the chosen location. One batched call per
   request, up to 20 destinations. Failure degrades to straight-line distance
   and the result is tagged `estimated`, so the Source popover can say the
   time is an estimate rather than quietly presenting a guess as a measurement
   (external-integrations.md section 3.3). */

import type { RoutesClient } from "./types.ts";

/** Bengaluru city traffic, used only in the degraded path and labelled as an
    estimate wherever it reaches a screen. */
const FALLBACK_METRES_PER_SECOND = 15_000 / 3_600;

const stub: RoutesClient = {
  async travelTimes({ destinations }) {
    return {
      results: destinations.map((d) => ({
        id: d.id,
        seconds: Math.max(60, Math.round(d.straightLineM / FALLBACK_METRES_PER_SECOND)),
      })),
      estimated: true,
    };
  },
};

function live(key: string): RoutesClient {
  return {
    async travelTimes(args) {
      const { origin, destinations } = args;
      try {
        const res = await fetch("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": "originIndex,destinationIndex,duration,condition",
          },
          body: JSON.stringify({
            origins: [{ waypoint: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } } }],
            destinations: destinations.slice(0, 20).map((d) => ({
              waypoint: { location: { latLng: { latitude: d.lat, longitude: d.lng } } },
            })),
            travelMode: "DRIVE",
          }),
        });
        if (!res.ok) throw new Error(`computeRouteMatrix ${res.status}`);

        const rows = (await res.json()) as Array<{ destinationIndex?: number; duration?: string; condition?: string }>;
        const results = destinations.map((d, i) => {
          const row = rows.find((r) => r.destinationIndex === i);
          const seconds = row?.duration ? Number(String(row.duration).replace("s", "")) : NaN;
          return {
            id: d.id,
            seconds: Number.isFinite(seconds)
              ? seconds
              : Math.round(d.straightLineM / FALLBACK_METRES_PER_SECOND),
          };
        });
        return { results, estimated: false };
      } catch {
        /* Degrades, never blocks (PRD 10.6). */
        return stub.travelTimes(args);
      }
    },
  };
}

export function routesClient(): RoutesClient {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? live(key) : stub;
}
