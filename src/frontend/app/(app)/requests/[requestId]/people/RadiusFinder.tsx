"use client";

/* Widening by sliding, not by pressing.
 *
 * PM 2026-12-07, verbatim: "rather than widen the area or widen whatever,
 * rather than a button, we can show a slider such that it will essentially
 * be the radius from the point which is marked on the map ... The moment he
 * slides, we can show on the map the circumference ... and once the
 * circumference increases, in case there is any user which is residing in
 * that area, now that user pin in red colour along with the name of the
 * user and corresponding details can appear on the screen ... we can
 * mention that this is the radius from your pinned location on the map."
 *
 * The button it replaces said "Try a wider area" and threw the person back
 * to the ask form to pick a different area - a guess, a reload, and no way
 * to see whether the wider area had anybody in it either. The slider
 * answers the real question ("how far do I have to look before I find
 * someone?") while you drag, because the answer is already on the client.
 *
 * WHY EVERY CANDIDATE IS SENT UP FRONT, and why that is not a disclosure:
 * dragging must be instant, so there is no round trip per step. The list is
 * store.nearbyLocals(), which IS matchHelpers' result - so the fixed rules
 * have already run (opted in, not blocked, same city, who she asked to hear
 * from, brokers only on an opt-in, and the 20 km ceiling). Each entry
 * carries a display name, their AREA's name and centroid, and a distance:
 * exactly what a revealed pin shows. No home, no position of their own
 * (constitution rule 4), no gender or age (rule 3). Widening moves DISTANCE
 * and nothing else, so the slider can never reveal somebody the rules
 * excluded for another reason.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { mapPinFor } from "@/lib/map";
import { AreaMap } from "./AreaMap";
import { VerifyBadge } from "@/components/VerifyBadge";

export interface NearbyLocal {
  person: { id: string; displayName: string; initials: string; verified: boolean; areaName?: string };
  areaName: string;
  centroid: { lat: number; lng: number };
  plot: { x: number; y: number };
  distanceKm: number;
}

export function RadiusFinder({
  requestId, areaName, landmarkName, plot, areaCentroid, candidates, maxKm,
}: {
  requestId: string;
  areaName: string;
  landmarkName: string | null;
  plot: { x: number; y: number };
  areaCentroid: { lat: number; lng: number };
  candidates: NearbyLocal[];
  /** The 20 km people rule, passed in rather than written here: the ceiling
      is a fixed rule and lives in rules.ts (constitution rule 6). */
  maxKm: number;
}) {
  const [radiusKm, setRadiusKm] = useState(2);

  const found = useMemo(
    () => candidates.filter((c) => c.distanceKm <= radiusKm),
    [candidates, radiusKm],
  );

  /* The next person outside the circle, so the slider can say where the
     first result actually is instead of making someone hunt for it. */
  const nextAt = useMemo(() => {
    const beyond = candidates.filter((c) => c.distanceKm > radiusKm);
    return beyond.length ? Math.ceil(beyond[0].distanceKm * 10) / 10 : null;
  }, [candidates, radiusKm]);

  const pins = [
    mapPinFor({
      id: "you",
      area: { id: "", cityId: "", name: areaName, centroid: areaCentroid, plot },
      replied: false,
      you: true,
    }),
    ...found.map((c) =>
      mapPinFor({
        id: c.person.id,
        area: { id: "", cityId: "", name: c.areaName, centroid: c.centroid, plot: c.plot },
        replied: false,
        you: false,
      }),
    ),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <AreaMap
        pins={pins}
        centre={areaCentroid}
        radiusKm={radiusKm}
        schematic={
          <SchematicRadius
            areaName={areaName}
            landmarkName={landmarkName}
            plot={plot}
            radiusKm={radiusKm}
            maxKm={maxKm}
            found={found}
          />
        }
      />

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label htmlFor="radius" style={{ fontSize: 14, fontWeight: 600 }}>
          How far from your pin should Ally look?
        </label>
        <input
          id="radius"
          type="range"
          min={1}
          max={maxKm}
          step={1}
          value={radiusKm}
          onChange={(e) => setRadiusKm(Number(e.target.value))}
          aria-valuetext={`${radiusKm} kilometres from ${landmarkName ?? areaName}`}
          style={{ width: "100%", accentColor: "var(--accent-deep)" }}
        />
        <div className="row" style={{ fontSize: 12.5 }}>
          <span className="muted">1 km</span>
          <strong style={{ marginLeft: "auto", marginRight: "auto" }}>{radiusKm} km</strong>
          <span className="muted">{maxKm} km</span>
        </div>
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          This is the radius from your pinned location on the map
          {landmarkName ? `, ${landmarkName}` : ` in ${areaName}`}. Ally never looks
          beyond {maxKm} km for people.
        </span>
      </div>

      {found.length === 0 ? (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong style={{ fontSize: 14 }}>Nobody within {radiusKm} km yet</strong>
          <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
            {nextAt !== null
              ? `The nearest person who can answer is about ${nextAt} km away — slide out to ${Math.ceil(nextAt)} km to see them.`
              : `Ally is new here. Your question is saved, and the moment someone within ${maxKm} km joins and chooses to answer, Ally can ask them.`}
          </span>
        </div>
      ) : (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong style={{ fontSize: 14 }}>
            {found.length} {found.length === 1 ? "person" : "people"} within {radiusKm} km
          </strong>
          {found.map((c) => (
            <div
              key={c.person.id}
              className="row"
              style={{ gap: 8, alignItems: "center", paddingBottom: 8, borderBottom: "1px solid var(--border)" }}
            >
              <span aria-hidden="true" className="avatar">{c.person.initials}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span className="row" style={{ gap: 6, fontSize: 14 }}>
                  <strong>{c.person.displayName}</strong>
                  <VerifyBadge verified={c.person.verified} />
                </span>
                <span className="muted" style={{ fontSize: 12 }}>
                  {c.areaName} · about {c.distanceKm < 1 ? "under 1" : c.distanceKm.toFixed(1)} km away
                </span>
              </div>
            </div>
          ))}
          <Link href={`/requests/${requestId}/people`} className="btn" style={{ minHeight: 40, fontSize: 14 }}>
            Ask these {found.length === 1 ? "person" : "people"}
          </Link>
        </div>
      )}
    </div>
  );
}

/** The circle on the hand-drawn map, for when Google is unavailable. The
    surface has no scale, so the circle is drawn against the slider's own
    range: at the maximum it reaches the edge. It shows the RELATIONSHIP
    between the radius and who is inside it, which is what the control is
    for, and the kilometre figure beside the slider is the precise part. */
function SchematicRadius({
  areaName, landmarkName, plot, radiusKm, maxKm, found,
}: {
  areaName: string;
  landmarkName: string | null;
  plot: { x: number; y: number };
  radiusKm: number;
  maxKm: number;
  found: NearbyLocal[];
}) {
  const pct = (radiusKm / maxKm) * 90;

  return (
    <div className="map">
      <div className="map-road-h" style={{ top: "28%", height: 10 }} />
      <div className="map-road-h" style={{ top: "62%", height: 6 }} />
      <div className="map-road-v" style={{ left: "45%", width: 10 }} />

      {/* The circumference, centred on the person's own pin. */}
      <span
        aria-hidden="true"
        style={{
          position: "absolute", left: `${plot.x}%`, top: `${plot.y}%`,
          width: `${pct}%`, aspectRatio: "1",
          transform: "translate(-50%, -50%)",
          borderRadius: "50%",
          border: "2px solid var(--accent-deep)",
          background: "color-mix(in srgb, var(--accent-deep) 8%, transparent)",
          transition: "width 120ms ease-out",
        }}
      />

      {found.map((c) => (
        <span
          key={c.person.id}
          className="pin"
          style={{ left: `${c.plot.x}%`, top: `${c.plot.y}%`, cursor: "default" }}
          role="img"
          aria-label={`${c.person.displayName}, ${c.areaName}`}
        >
          <span
            style={{
              width: 18, height: 18, borderRadius: "50%",
              background: "var(--danger)", border: "2px solid #fff",
              boxShadow: "0 1px 4px rgba(0,0,0,0.3)",
            }}
          />
        </span>
      ))}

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
    </div>
  );
}
