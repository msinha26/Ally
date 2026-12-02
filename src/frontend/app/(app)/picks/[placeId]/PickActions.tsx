"use client";

/* Actions on a pick (PRD 7.2 S9). A Like offers a rhythm slot; a "Not for me"
   takes a one-tap reason and changes the next list in the same request. */

import { useState } from "react";
import Link from "next/link";
import { addSlotAction, feedbackAction } from "@/lib/actions";

const REASONS = [
  { id: "too_far", label: "Too far" },
  { id: "too_loud", label: "Too loud" },
  { id: "too_costly", label: "Too costly" },
  { id: "other", label: "Something else" },
];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function PickActions({
  pickId, placeId, placeName, mapsUrl, areaId, saved,
}: {
  pickId: string;
  placeId: string;
  placeName: string;
  mapsUrl: string;
  areaId: string;
  saved: boolean;
}) {
  const [showReasons, setShowReasons] = useState(false);
  const [showRhythm, setShowRhythm] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (done === "not_for_me") {
    return (
      <div className="notice notice-info">
        Noted. Ally will leave places like this out, and you can see what it learned in{" "}
        <Link href="/settings">How Ally sees you</Link>.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <form action={feedbackAction} style={{ flex: 1, minWidth: 120 }}>
          <input type="hidden" name="pickId" value={pickId} />
          <input type="hidden" name="action" value="save" />
          <button type="submit" className="btn2" style={{ width: "100%" }} disabled={saved}>
            {saved ? "Saved" : "Save"}
          </button>
        </form>

        <a href={mapsUrl} target="_blank" rel="noreferrer" className="btn2" style={{ flex: 1, minWidth: 140 }}>
          Open in maps
        </a>

        <form
          action={feedbackAction}
          style={{ flex: 1, minWidth: 120 }}
          onSubmit={() => setShowRhythm(true)}
        >
          <input type="hidden" name="pickId" value={pickId} />
          <input type="hidden" name="action" value="like" />
          <button type="submit" className="btn" style={{ width: "100%" }}>Like</button>
        </form>
      </div>

      {/* A Like offers a rhythm slot. The slot is created only on the person's
          yes, with the day and time THEY choose (R-25, Journey 8). */}
      {showRhythm && (
        <form
          action={addSlotAction}
          className="card"
          style={{ display: "flex", flexDirection: "column", gap: 10 }}
        >
          <strong className="h2">Would you like to go there regularly?</strong>
          <input type="hidden" name="placeId" value={placeId} />
          <input type="hidden" name="title" value={placeName} />

          <label className="field">
            Which day?
            <select name="weekday" className="select" defaultValue="5">
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>

          <div style={{ display: "flex", gap: 8 }}>
            <label className="field" style={{ flex: 1 }}>
              From
              <input name="startTime" type="time" className="input" defaultValue="16:00" />
            </label>
            <label className="field" style={{ flex: 1 }}>
              To
              <input name="endTime" type="time" className="input" defaultValue="18:00" />
            </label>
          </div>

          <button type="submit" className="btn">Add it to my rhythm</button>
          <button type="button" className="btn2" onClick={() => setShowRhythm(false)}>Not now</button>
          <span className="muted" style={{ fontSize: 12 }}>
            Ally will remind you before each one, and won&apos;t ask whether you went every week.
          </span>
        </form>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn2" style={{ flex: 1, minWidth: 140 }} onClick={() => setShowReasons((v) => !v)}>
          Not for me
        </button>
        <Link href={`/ask?mode=ask_locals&area=${areaId}`} className="btn2" style={{ flex: 1.4, minWidth: 180 }}>
          Ask locals about this place
        </Link>
      </div>

      {showReasons && (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 14 }}>What wasn&apos;t right?</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {REASONS.map((r) => (
              <form key={r.id} action={feedbackAction} onSubmit={() => setDone("not_for_me")}>
                <input type="hidden" name="pickId" value={pickId} />
                <input type="hidden" name="action" value="not_for_me" />
                <input type="hidden" name="reason" value={r.id} />
                <button type="submit" className="chip">{r.label}</button>
              </form>
            ))}
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            One tap. This changes the next list straight away, and Ally remembers it.
          </span>
        </div>
      )}

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <strong className="h2" style={{ fontSize: 15 }}>Been here?</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          Your flag helps the next person. Only verified members&apos; flags count towards what others
          see.
        </span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {["Felt safe", "Take care at night", "Not great", "It's closed"].map((l) => (
            <button key={l} type="button" className="chip" onClick={() => setDone(null)}>{l}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
