"use client";

/* Which map the screen gets.

   The Maps JavaScript API when a browser key is configured, and the existing
   schematic otherwise — including when the script fails to load, is blocked,
   or has its referrer refused. The screen works either way, because a map
   provider's bad day must not blank it (PRD 10.6).

   Both surfaces render the SAME MapPin objects: an area centroid, an area
   name, whether that person replied. Neither is given anything finer, so
   swapping between them cannot change what is disclosed (PRD 8.3). */

import { useState } from "react";
import type { MapPin } from "@/lib/map";
import { mapsMode } from "@/lib/map";
import { GoogleAreaMap } from "@/components/GoogleAreaMap";

export function AreaMap({
  pins, centre, selectedId, onSelect, schematic, radiusKm,
}: {
  pins: MapPin[];
  centre: { lat: number; lng: number };
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** The hand-drawn fallback, rendered when Google is unavailable. */
  schematic: React.ReactNode;
  /** Draw a circle of this many km around `centre` (PM 2026-12-07). The
      schematic draws its own; this is passed through to Google. */
  radiusKm?: number;
}) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
  const [unavailable, setUnavailable] = useState(false);

  if (mapsMode(key) === "schematic" || unavailable) return <>{schematic}</>;

  return (
    <GoogleAreaMap
      apiKey={key!}
      pins={pins}
      centre={centre}
      selectedId={selectedId}
      onSelect={onSelect}
      radiusKm={radiusKm}
      onUnavailable={() => setUnavailable(true)}
    />
  );
}
