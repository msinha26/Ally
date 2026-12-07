"use client";

/* Where you are asking from (item 33).

   Two ways to say it, and neither of them is an address:

     - "Use my current location", which reads the browser's position and
       immediately resolves it to the NEAREST NEIGHBOURHOOD. The coordinate is
       never sent to Ally and never stored — `areaNearest` runs on it and the
       area id is what gets saved (PRD 8.3, R-05).
     - pick an area, then type a landmark near you: a public place
       anyone could name. The list is no longer offered as a dropdown:
       the seeded landmarks were demo data presented as real (PM rule
       2026-12-03), and no live landmark source exists yet, so the field
       is whatever the person actually types.

   The map then shows that pin, whether or not anyone has joined yet. */

import { useEffect, useState, useTransition } from "react";
import { setAskingFromAction, shareNearestAreaAction } from "@/lib/actions";

export function LocationPicker({
  requestId, areas, areaId, landmarkName,
}: {
  requestId: string;
  areas: Array<{ id: string; name: string }>;
  areaId: string;
  landmarkName: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  /* The chosen area, held here so a half-made choice survives a re-render,
     and pulled back in step whenever the server says the pin moved -
     including when "Use my current location" moves it (PM 2026-12-07). */
  const [chosen, setChosen] = useState(areaId);
  useEffect(() => { setChosen(areaId); }, [areaId]);

  function useMyLocation() {
    setProblem(null);
    if (!("geolocation" in navigator)) {
      setProblem("This browser can't share a location. Pick an area instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        /* Resolved to a neighbourhood here, in the browser's own hands, and
           only the area id travels. */
        startTransition(() => {
          void shareNearestAreaAction(requestId, pos.coords.latitude, pos.coords.longitude);
        });
      },
      () => setProblem("Ally couldn't get your location. Pick an area instead."),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <strong className="h2" style={{ fontSize: 15 }}>Where are you asking from?</strong>
        <span className="meta" style={{ display: "block", marginTop: 2 }}>
          {landmarkName ? `Near ${landmarkName}` : "Your neighbourhood"} — this is what the pin shows.
        </span>
      </div>

      <button
        type="button"
        className="btn2"
        onClick={useMyLocation}
        disabled={pending}
        style={{ gap: 10, justifyContent: "flex-start" }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          <circle cx="12" cy="12" r="8" />
        </svg>
        {pending ? "Finding your neighbourhood…" : "Use my current location"}
      </button>

      {problem && <span role="alert" className="notice notice-warn" style={{ fontSize: 12 }}>{problem}</span>}

      <form action={setAskingFromAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <input type="hidden" name="requestId" value={requestId} />

        <label className="field">
          Area
          {/* CONTROLLED, and resynced when the server's value changes.
              PM 2026-12-07: "When another area is selected from dropdown,
              the dropdown selection must stay and not default to previous
              selection." defaultValue only applies when the element
              MOUNTS, so after the server action revalidated this screen
              React reconciled the same <select> and the new areaId was
              never applied - the old area came back under the person's
              choice. */}
          <select
            name="areaId"
            className="select"
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
          >
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>

        <label className="field">
          Nearest landmark (optional)
          <input name="landmarkName" className="input" placeholder="e.g. near the metro station" />
        </label>

        <button type="submit" className="btn2">Update the pin</button>
      </form>

      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        Ally plots neighbourhoods and public landmarks, never an address. If you share your location
        it is turned into the nearest neighbourhood in your browser, and the exact position is not
        sent or kept.
      </span>
    </div>
  );
}
