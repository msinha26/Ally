"use client";

import { askLocalsAction, setModeAction } from "@/lib/actions";
import type { RequestKind } from "@/lib/types";

const MODES: Array<{ id: RequestKind; label: string }> = [
  { id: "places", label: "Answer" },
  { id: "housing", label: "Find a place" },
  { id: "company", label: "Find company" },
];

/** Pre-selected from the question, and switchable (PRD 7.2 S8). */
export function ModeChips({ requestId, current }: { requestId: string; current: RequestKind }) {
  const active = current === "fact" || current === "ask_locals" ? "places" : current;

  return (
    <div role="group" aria-label="What you need" style={{ display: "flex", gap: 8 }}>
      {MODES.map((m) => (
        <form key={m.id} action={setModeAction.bind(null, requestId, m.id)} style={{ flex: m.id === "company" ? 1.15 : 1 }}>
          <button
            type="submit"
            className={active === m.id ? "chip chip-on" : "chip"}
            style={{ width: "100%", minHeight: 40 }}
            aria-pressed={active === m.id}
          >
            {m.label}
          </button>
        </form>
      ))}
    </div>
  );
}

/**
 * Notifying locals needs the person's explicit go-ahead, and it never becomes
 * automatic (PRD 8.7). This form IS that go-ahead.
 */
export function AskLocalsForm({
  requestId, areaId, label, showAudience, showBrokers, primary,
}: {
  requestId: string;
  areaId: string | null;
  label: string;
  showAudience?: boolean;
  showBrokers?: boolean;
  primary?: boolean;
}) {
  return (
    <form
      action={askLocalsAction.bind(null, requestId)}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <input type="hidden" name="areaId" value={areaId ?? ""} />

      {showAudience && (
        <label className="field">
          Who would you like to hear from?
          <select name="audience" className="select" defaultValue="anyone">
            <option value="anyone">Anyone nearby</option>
            <option value="women_only">Women only</option>
          </select>
        </label>
      )}

      {showBrokers && (
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
          <input type="checkbox" name="includeBrokers" style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
          Talk to brokers too (always labelled)
        </label>
      )}

      <button type="submit" className={primary ? "btn" : "btn2"}>{label}</button>
    </form>
  );
}
