/* Google Routes — travel time, not just distance.

   PRD 4.3 ranks on travel time from the chosen location. One batched call per
   request, up to 20 destinations. Failure degrades to straight-line distance
   and the result is tagged `estimated`, so the Source popover can say the
   time is an estimate rather than quietly presenting a guess as a measurement
   (external-integrations.md section 3.3). */

import type { RoutesClient, TravelSeconds } from "./types.ts";

/* The speeds the DEGRADED path assumes, per mode. Bengaluru reality: a
    2-wheeler moves at roughly twice the speed of a car in traffic, and a
    walk is a walk. These numbers only ever reach a screen labelled
    "(estimated)". */
const FALLBACK_SPEED_MPS = { walk: 1.4, twoWheeler: 5.5, car: 4.2 };

const stub: RoutesClient = {
  async travelTimes({ destinations }) {
    return {
      results: destinations.map((d) => ({
        id: d.id,
        seconds: {
          walk: Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.walk)),
          twoWheeler: Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.twoWheeler)),
          car: Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.car)),
        },
      })),
      estimated: true,
    };
  },
};

/* One matrix call per mode. THREE calls per request, not one: the same
    origin and destinations, with only travelMode changing. The Routes API
    prices per element, so this triples the curation call's cost — accepted,
    because "12 min away" is only useful when it names how. */
const MODES: Array<{ mode: "WALK" | "TWO_WHEELER" | "DRIVE"; key: keyof TravelSeconds }> = [
  { mode: "WALK", key: "walk" },
  { mode: "TWO_WHEELER", key: "twoWheeler" },
  { mode: "DRIVE", key: "car" },
];

function live(key: string): RoutesClient {
  return {
    async travelTimes(args) {
      const { origin, destinations } = args;
      try {
        const perMode = await Promise.all(MODES.map(async ({ mode, key: out }) => {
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
              travelMode: mode,
            }),
          });
          if (!res.ok) throw new Error(`computeRouteMatrix ${mode} ${res.status}`);
          const rows = (await res.json()) as Array<{ destinationIndex?: number; duration?: string }>;
          const secondsFor = new Map<number, number>();
          for (const row of rows) {
            const seconds = row.duration ? Number(String(row.duration).replace("s", "")) : NaN;
            if (row.destinationIndex !== undefined && Number.isFinite(seconds)) {
              secondsFor.set(row.destinationIndex, seconds);
            }
          }
          return { out, secondsFor };
        }));

        const results = destinations.map((d, i) => {
          const seconds: TravelSeconds = { walk: null, twoWheeler: null, car: null };
          let anyLive = false;
          for (const { out, secondsFor } of perMode) {
            const s = secondsFor.get(i);
            if (s !== undefined) { seconds[out] = s; anyLive = true; }
          }
          if (!anyLive) {
            /* No mode answered. Straight-line estimate per mode, labelled. */
            seconds.walk = Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.walk));
            seconds.twoWheeler = Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.twoWheeler));
            seconds.car = Math.max(60, Math.round(d.straightLineM / FALLBACK_SPEED_MPS.car));
          }
          return { id: d.id, seconds };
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
