"use client";

/* Actions on a pick (PRD 7.2 S9). The old Save / Like / "Not for me" buttons
   are GONE (PM 2026-12-16): the only feedback a pick card takes now is the
   "Been here?" row - one tap on a chip, or "Others" and type it - and every
   answer is written to the ledger against this pick (which carries the
   curation request and its area), with the moment it was given. */

import { useState } from "react";
import Link from "next/link";
import { feedbackAction } from "@/lib/actions";

const BEEN_HERE = ["Felt safe", "Take care at night", "Not great", "It's closed"];

export function PickActions({
  pickId, placeName, mapsUrl, areaId,
}: {
  pickId: string;
  placeName: string;
  mapsUrl: string;
  areaId: string;
}) {
  const [showOther, setShowOther] = useState(false);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className="notice notice-info">
        Noted — saved against this recommendation. You can see what Ally learned in{" "}
        <Link href="/settings">How Ally sees you</Link>.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <a href={mapsUrl} target="_blank" rel="noreferrer" className="btn2" style={{ flex: 1, minWidth: 140 }}>
          Open in maps
        </a>
        {/* PM 2026-12-16: the question asked from a pick is ABOUT that pick -
           carry its name so the ask screen is pre-filled for it. After Ask
           the person lands on the people map (askAction redirects there). */}
        <Link href={`/ask?mode=ask_locals&area=${areaId}&place=${encodeURIComponent(placeName)}`} className="btn2" style={{ flex: 1.4, minWidth: 180 }}>
          Ask locals instead
        </Link>
      </div>

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <strong className="h2" style={{ fontSize: 15 }}>Been here?</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          Your flag helps the next person. Only verified members&apos; flags count towards what others
          see.
        </span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {BEEN_HERE.map((l) => (
            <form key={l} action={feedbackAction} onSubmit={() => setDone(true)}>
              <input type="hidden" name="pickId" value={pickId} />
              <input type="hidden" name="action" value="been_there" />
              <input type="hidden" name="reason" value={l} />
              <button type="submit" className="chip">{l}</button>
            </form>
          ))}
          {/* PM 2026-12-16: an "Others" option beside the fixed chips - when
              clicked, a small text box opens and whatever the person types
              (safe, closed, anything else) is saved the same way. */}
          <button type="button" className="chip" onClick={() => setShowOther((v) => !v)}>
            Others
          </button>
        </div>
        {showOther && (
          <form action={feedbackAction} onSubmit={() => setDone(true)}
            style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input type="hidden" name="pickId" value={pickId} />
            <input type="hidden" name="action" value="been_there" />
            <label className="field">
              Anything else worth telling the next person?
              <textarea
                name="reason"
                className="input"
                rows={3}
                maxLength={280}
                placeholder="e.g. safe after dark, closed on Sundays, …"
                style={{ resize: "vertical", width: "100%" }}
                autoFocus
              />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="btn">Save</button>
              <button type="button" className="btn2" onClick={() => setShowOther(false)}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
