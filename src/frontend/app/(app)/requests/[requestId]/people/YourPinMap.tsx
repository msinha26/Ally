"use client";

/* The map you see when nobody has joined your area yet (item 33).

   Before this, "no one has joined" was a paragraph where the map should have
   been, and the screen had nothing on it to orient by. The map is the point of
   the screen, so the map stays: your own pin on it, at the neighbourhood or
   the landmark you chose.

   Pins here are centroids and public landmarks, exactly as they are when other
   people appear on them (PRD 8.3). */

import { mapPinFor } from "@/lib/map";
import { AreaMap } from "./AreaMap";

export function YourPinMap({
  areaName, landmarkName, plot, areaCentroid,
}: {
  areaName: string;
  landmarkName: string | null;
  plot: { x: number; y: number };
  areaCentroid: { lat: number; lng: number };
}) {
  /* One pin, the person's own, at the centre of their neighbourhood. The
     landmark names which part of it they mean; it does not move the pin,
     because Ally has no coordinate for a typed landmark. */
  const pins = [
    mapPinFor({
      id: "you",
      area: { id: "", cityId: "", name: areaName, centroid: areaCentroid, plot },
      replied: false,
      you: true,
    }),
  ];

  return (
    <AreaMap pins={pins} centre={areaCentroid} schematic={<SchematicPinMap areaName={areaName} landmarkName={landmarkName} plot={plot} />} />
  );
}

function SchematicPinMap({
  areaName, landmarkName, plot,
}: {
  areaName: string;
  landmarkName: string | null;
  plot: { x: number; y: number };
}) {
  return (
    <div className="map">
      <div className="map-road-h" style={{ top: "28%", height: 10 }} />
      <div className="map-road-h" style={{ top: "62%", height: 6 }} />
      <div className="map-road-v" style={{ left: "45%", width: 10 }} />

      <span
        aria-hidden="true"
        style={{ position: "absolute", left: "48%", top: "22%", fontSize: 12, color: "var(--ink-muted)" }}
      >
        {areaName}
      </span>

      {/* You. A ring rather than a filled pin, so it never reads as another
          person waiting to be messaged. */}
      <span
        className="pin"
        style={{ left: `${plot.x}%`, top: `${plot.y}%`, cursor: "default" }}
        role="img"
        aria-label={`You are asking from ${landmarkName ?? areaName}`}
      >
        <span
          style={{
            width: 22, height: 22, borderRadius: "50%",
            background: "var(--surface)", border: "3px solid var(--accent-deep)",
            boxShadow: "0 0 0 6px rgba(140, 47, 75, 0.14)",
          }}
        />
      </span>

      <span
        style={{
          position: "absolute", left: 14, bottom: 14, right: 14,
          display: "flex", alignItems: "center", gap: 8,
          background: "var(--surface)", border: "1px solid var(--border)",
          borderRadius: "var(--r-pill)", padding: "8px 14px", fontSize: 13,
          boxShadow: "var(--shadow)",
        }}
      >
        <span
          aria-hidden="true"
          style={{ width: 10, height: 10, borderRadius: "50%", border: "3px solid var(--accent-deep)" }}
        />
        You&apos;re asking from <strong>{landmarkName ?? areaName}</strong>
      </span>
    </div>
  );
}
