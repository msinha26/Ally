"use client";

/* Where Ally is curating for (items 5, 37, 45).

   Three controls, stacked, because they are three different questions and
   putting them on one line is what made this row overflow:

     1. the area           a select
     2. where I am now     resolves a position to a neighbourhood
     3. nearest landmark   typed, to say which part of the area is meant

   Any message — an error, or confirmation of the landmark — sits on its OWN
   line underneath, never beside the controls.

   The landmark is a LABEL. Ally has no coordinate for free text, so it never
   moves a stated distance: distances stay measured from the area's centroid,
   which is a figure Ally can source (PRD 8.1). */

import { useEffect, useRef, useState, useTransition } from "react";
import {
  setSearchAreaAction, setSearchAreaFromPositionAction, setSearchLandmarkAction,
} from "@/lib/actions";

export function AreaSelect({
  areas, current, homeAreaId, landmark, landmarkSuggestions,
}: {
  areas: Array<{ id: string; name: string }>;
  current: string;
  homeAreaId: string | null;
  landmark: string | null;
  /** Known public places in the chosen area, offered while typing. */
  landmarkSuggestions: string[];
}) {
  const areaFormRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  /* CONTROLLED, not uncontrolled.
     `defaultValue` applies only when the node first mounts, so after the
     server action re-rendered the page React kept the old DOM and the select
     snapped back to whatever it was showing before. Holding the value in
     state means the person's choice stays on screen the instant they make
     it, and `useEffect` re-syncs if the server comes back with something
     different — which it will when they pick "Use my home area". */
  const [chosen, setChosen] = useState(current);
  useEffect(() => { setChosen(current); }, [current]);

  function useMyLocation() {
    setProblem(null);
    if (!("geolocation" in navigator)) {
      setProblem("This browser can't share a location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => startTransition(() => {
        void setSearchAreaFromPositionAction(pos.coords.latitude, pos.coords.longitude);
      }),
      () => setProblem("Ally couldn't get your location."),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      {/* ---- row 1: the area, and where I am now ---- */}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <form ref={areaFormRef} action={setSearchAreaAction} style={{ display: "inline-flex" }}>
          <label className="sr-only" htmlFor="search-area">Where should Ally look?</label>
          <select
            id="search-area"
            name="areaId"
            className="select"
            value={chosen}
            onChange={(e) => {
              setChosen(e.target.value);
              areaFormRef.current?.requestSubmit();
            }}
            style={{
              minHeight: 36, padding: "0 26px 0 10px", fontSize: 12, borderRadius: 999,
              color: "var(--accent-deep)", borderColor: "var(--border)",
              background: "var(--surface)", width: "auto",
            }}
          >
            {homeAreaId && <option value="home">Use my home area</option>}
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <noscript>
            <button type="submit" className="chip" style={{ minHeight: 36, marginLeft: 6 }}>Change</button>
          </noscript>
        </form>

        <button
          type="button"
          onClick={useMyLocation}
          disabled={pending}
          className="chip"
          style={{ gap: 6, minHeight: 36, fontSize: 12 }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <circle cx="12" cy="12" r="8" />
            <path d="M12 1v3M12 20v3M1 12h3M20 12h3" />
          </svg>
          {pending ? "Finding…" : "Where I am now"}
        </button>
      </span>

      {/* ---- row 2: the nearest landmark, typed ---- */}
      <form
        action={setSearchLandmarkAction}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
      >
        <label className="sr-only" htmlFor="search-landmark">Nearest landmark</label>
        <input
          id="search-landmark"
          name="landmark"
          className="input"
          list="landmark-options"
          key={landmark ?? ""}
          defaultValue={landmark ?? ""}
          maxLength={80}
          placeholder="Nearest landmark, e.g. Agara Lake"
          autoComplete="off"
          style={{
            minHeight: 36, width: 220, fontSize: 12, borderRadius: 999,
            padding: "0 12px", borderColor: "var(--border)",
          }}
        />
        <datalist id="landmark-options">
          {landmarkSuggestions.map((n) => <option key={n} value={n} />)}
        </datalist>
        <button type="submit" className="chip" style={{ minHeight: 36, fontSize: 12 }}>
          {landmark ? "Update" : "Add"}
        </button>
      </form>

      {/* ---- the message line, on its own, always ---- */}
      {problem ? (
        <span role="alert" className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          {problem} Pick an area above instead.
        </span>
      ) : landmark ? (
        <span className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          Near {landmark}. Distances are measured from the centre of the area.
        </span>
      ) : null}
    </span>
  );
}
