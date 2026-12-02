"use client";

import { useState } from "react";
import { PersonSheet, SafetyMenu, type PublicPersonView } from "@/components/Trust";
import { blockAction, openThreadAction } from "@/lib/actions";
import { mapPinFor, nearestPinIndex } from "@/lib/map";
import { AreaMap } from "./AreaMap";

interface Entry {
  person: PublicPersonView;
  areaName: string;
  plot: { x: number; y: number };
  /** The AREA's centroid — the only position the page ever holds. */
  areaCentroid: { lat: number; lng: number };
  replied: boolean;
  matchReason: Record<string, unknown>;
}

export function PeopleBoard({
  requestId, areaName, centreName, centre, people, isCompany,
}: {
  requestId: string;
  areaName: string;
  centreName: string;
  centre: { lat: number; lng: number };
  people: Entry[];
  isCompany: boolean;
}) {
  /* Everyone who opted into being contacted for this request is a pin from
     the start, and the NEAREST pin opens selected: the person least far away
     is on the right before the first tap, so the pane is never empty. */
  const [sel, setSel] = useState(() =>
    nearestPinIndex(
      people.map((e) => ({ id: e.person.id, areaCentroid: e.areaCentroid, areaName: e.areaName, replied: e.replied })),
      centre,
    ),
  );
  const [blocked, setBlocked] = useState<string[]>([]);
  /* On a phone the detail pane sits below the map, past the fold, so a pin tap
     would look like it did nothing. Opening it as a sheet makes
     pin -> profile -> chat one gesture (item 10). Above 860px the pane is
     already beside the map and the sheet never applies. */
  const [sheetOpen, setSheetOpen] = useState(false);
  const current = people[Math.min(sel, people.length - 1)];

  return (
    <div className="cols">
      <div className="col">
        {/* Google when a browser key is set, the schematic otherwise. Both
            are given the same MapPin objects, so what is disclosed cannot
            change with the surface (PRD 8.3). */}
        <AreaMap
          pins={people.map((e) =>
            mapPinFor({
              id: e.person.id,
              area: { id: "", cityId: "", name: e.areaName, centroid: e.areaCentroid, plot: e.plot },
              replied: e.replied,
            }),
          )}
          centre={centre}
          selectedId={current.person.id}
          onSelect={(id) => {
            const i = people.findIndex((e) => e.person.id === id);
            if (i >= 0) { setSel(i); setSheetOpen(true); }
          }}
          schematic={
            <div className="map">
              {/* A schematic stand-in for the Maps JavaScript API. The real
                  map gets the same payload: an area centroid and nothing else. */}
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
                  onClick={() => { setSel(i); setSheetOpen(true); }}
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
            </div>
          }
        />

        <p style={{ margin: 0, fontSize: 11 }} className="muted">
          Tap any pin to see and contact other people in the area. Pins show neighbourhoods only,
          never exact locations, and people in the same area share a pin.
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

      <div className={sheetOpen ? "col people-sheet-open" : "col"}>
        {sheetOpen && (
          <button
            type="button"
            className="show-sm"
            onClick={() => setSheetOpen(false)}
            style={{
              alignSelf: "flex-end", minHeight: 44, minWidth: 44, border: "none",
              background: "none", fontSize: 20, color: "var(--ink-muted)", cursor: "pointer",
            }}
            aria-label="Close this profile"
          >
            ×
          </button>
        )}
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

              {/* One Block, inside the safety menu. There used to be two.
                  Emergency is NOT here: this pane is the way to a chat, and
                  Emergency stays on the main nav and the Emergency screen
                  rather than beside a conversation (item 11). */}
              <form
                action={blockAction}
                onSubmit={() => setBlocked((b) => [...b, current.person.id])}
                style={{ display: "contents" }}
              >
                <input type="hidden" name="userId" value={current.person.id} />
                <input type="hidden" name="back" value={`/requests/${requestId}/people`} />
                <SafetyMenu subjectId={current.person.id} blockButton showEmergency={false} />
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
