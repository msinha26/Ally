"use client";

import { useState } from "react";
import { PersonSheet, SafetyMenu, type PublicPersonView } from "@/components/Trust";
import { blockAction, openThreadAction, showDifferentAction } from "@/lib/actions";

interface Entry {
  person: PublicPersonView;
  areaName: string;
  plot: { x: number; y: number };
  replied: boolean;
  matchReason: Record<string, unknown>;
}

export function PeopleBoard({
  requestId, areaName, centreName, people, isCompany,
}: {
  requestId: string;
  areaName: string;
  centreName: string;
  people: Entry[];
  isCompany: boolean;
}) {
  const [sel, setSel] = useState(0);
  const [blocked, setBlocked] = useState<string[]>([]);
  const current = people[Math.min(sel, people.length - 1)];

  return (
    <div className="cols">
      <div className="col">
        <div className="map">
          {/* A schematic stand-in for the Maps JavaScript API. The real map gets
              the same payload: an area centroid and nothing else. */}
          <div className="map-road-h" style={{ top: "28%", height: 10 }} />
          <div className="map-road-h" style={{ top: "62%", height: 6 }} />
          <div className="map-road-v" style={{ left: "45%", width: 10 }} />
          <span style={{ position: "absolute", left: "48%", top: "22%", fontSize: 12, color: "var(--ink-muted)" }}>
            {centreName}
          </span>

          {people.map((e, i) => (
            <button
              key={e.person.id}
              type="button"
              className="pin"
              style={{ left: `${e.plot.x}%`, top: `${e.plot.y}%` }}
              aria-label={`Open ${e.person.displayName}, ${e.areaName}`}
              aria-pressed={i === sel}
              onClick={() => setSel(i)}
            >
              <span
                style={{
                  width: i === sel ? 26 : 16,
                  height: i === sel ? 26 : 16,
                  background: e.replied ? "var(--accent-deep)" : "var(--accent-mid)",
                }}
              />
            </button>
          ))}

          <form action={showDifferentAction.bind(null, requestId)}>
            <button
              type="submit"
              className="chip"
              style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 12, minHeight: 40, whiteSpace: "nowrap" }}
            >
              Show me different people
            </button>
          </form>
        </div>

        <p style={{ margin: 0, fontSize: 11 }} className="muted">
          Pins show neighbourhoods only, never exact locations. People in the same area share a pin.
        </p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {people.map((e, i) => (
            <button
              key={e.person.id}
              type="button"
              className={i === sel ? "chip chip-on" : "chip"}
              onClick={() => setSel(i)}
            >
              {e.person.displayName}
              {e.replied && " ·  replied"}
            </button>
          ))}
        </div>
      </div>

      <div className="col">
        <PersonSheet person={current.person}>
          {typeof current.matchReason.score === "number" && (
            <span className="muted" style={{ fontSize: 12 }}>
              Surfaced for {areaName}: same-area preference, topic fit and shared interests.
            </span>
          )}

          {isCompany && (
            <span className="notice notice-info">
              Only people who chose to be company are shown, in Bengaluru and within 20 km. Either of
              you can start the conversation, and Ally can suggest a public place.
            </span>
          )}

          {blocked.includes(current.person.id) ? (
            <span className="notice notice-info">
              Blocked. They can&apos;t message you or see you on the map, and they aren&apos;t told.
            </span>
          ) : (
            <>
              <form action={openThreadAction.bind(null, requestId, current.person.id)}>
                <button type="submit" className="btn" style={{ width: "100%" }}>
                  Message {current.person.displayName.split(" ")[0]}
                </button>
              </form>

              <SafetyMenu
                subjectId={current.person.id}
                onBlock={undefined}
              />

              <form
                action={blockAction}
                onSubmit={() => setBlocked((b) => [...b, current.person.id])}
              >
                <input type="hidden" name="userId" value={current.person.id} />
                <input type="hidden" name="back" value={`/requests/${requestId}/people`} />
                <button type="submit" className="btn2" style={{ width: "100%" }}>Block</button>
              </form>
            </>
          )}
        </PersonSheet>

        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Numbers stay hidden. Contact happens in chat on Ally, and only you can share your own
          number.
        </p>
      </div>
    </div>
  );
}
