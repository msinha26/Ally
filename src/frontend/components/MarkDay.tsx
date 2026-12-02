"use client";

/* One occurrence of one rhythm slot, and the person's own note on it.

   Three states, and the third is a real one: a day nobody marked stays
   unmarked. Tapping the state you already chose clears it again. */

import { markRhythmAction } from "@/lib/actions";

export function MarkDay({
  slotId, date, title, startTime, outcome,
}: {
  slotId: string;
  date: string;
  title: string;
  startTime: string;
  outcome: "done" | "missed" | null;
}) {
  return (
    <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
      <span style={{ fontSize: 14, minWidth: 0 }}>
        {title}
        <span className="muted" style={{ fontSize: 12 }}> · {startTime}</span>
      </span>

      <span style={{ display: "flex", gap: 6 }}>
        {(["done", "missed"] as const).map((o) => (
          <form key={o} action={markRhythmAction}>
            <input type="hidden" name="slotId" value={slotId} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="outcome" value={o} />
            <button
              type="submit"
              className={outcome === o ? "chip chip-on" : "chip"}
              aria-pressed={outcome === o}
              style={{ minHeight: 36, fontSize: 12 }}
            >
              {o === "done" ? "Went" : "Missed"}
            </button>
          </form>
        ))}
      </span>
    </div>
  );
}
