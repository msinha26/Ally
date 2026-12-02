"use client";

/* The search area (item 5).

   The old "near HSR Layout" label was a statement about where the picks came
   from that the person could not act on. This is the same line, made into the
   control: choosing an area re-measures Curated for you and Essentials, and
   becomes the area the next question searches. */

import { useRef, useState, useTransition } from "react";
import { setSearchAreaAction, setSearchAreaFromPositionAction } from "@/lib/actions";

export function AreaSelect({
  areas, current, homeAreaId,
}: {
  areas: Array<{ id: string; name: string }>;
  current: string;
  homeAreaId: string | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  /* "Where I am now", without Ally ever learning where that is: the browser's
     position is turned into the nearest NEIGHBOURHOOD before anything is
     sent, and the coordinate is not stored (PRD 8.3, R-05). */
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
      () => setProblem("Ally couldn't get your location. Pick an area instead."),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
    <form ref={formRef} action={setSearchAreaAction} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <label className="sr-only" htmlFor="search-area">Where should Ally look?</label>
      <select
        id="search-area"
        name="areaId"
        className="select"
        defaultValue={current}
        onChange={() => formRef.current?.requestSubmit()}
        style={{
          minHeight: 36, padding: "0 26px 0 8px", fontSize: 12, borderRadius: 999,
          color: "var(--accent-deep)", borderColor: "var(--border)", background: "var(--surface)",
          width: "auto",
        }}
      >
        {homeAreaId && <option value="home">Use my home area</option>}
        {areas.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
      {/* Works without JavaScript too. */}
      <noscript>
        <button type="submit" className="chip" style={{ minHeight: 36 }}>Change</button>
      </noscript>
    </form>

    <button
      type="button"
      onClick={useMyLocation}
      disabled={pending}
      className="chip"
      style={{ gap: 6, minHeight: 36, fontSize: 12 }}
      title="Curate for where you are now"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <circle cx="12" cy="12" r="8" />
        <path d="M12 1v3M12 20v3M1 12h3M20 12h3" />
      </svg>
      {pending ? "Finding…" : "Where I am now"}
    </button>

    {problem && (
      <span role="alert" className="muted" style={{ fontSize: 11 }}>{problem}</span>
    )}
    </span>
  );
}
