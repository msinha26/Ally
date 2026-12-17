"use client";

import { surveyAction } from "@/lib/actions";

/** The satisfaction rating, 1 to 5 taps - the same shape as the settled
 *  questions (R-31). Reached from the check-in email sent at day 30, 60
 *  and 90. */
export function SatisfactionForm({ dayIndex, score }: { dayIndex: 30 | 60 | 90; score: number | null }) {
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ fontSize: 15, lineHeight: 1.5 }}>
        How satisfied are you with Ally so far? (day {dayIndex})
      </span>

      <div style={{ display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <form key={n} action={surveyAction} style={{ flex: 1 }}>
            <input type="hidden" name="instrument" value="satisfaction" />
            <input type="hidden" name="dayIndex" value={dayIndex} />
            <input type="hidden" name="score" value={n} />
            <button
              type="submit"
              className={score === n ? "chip chip-on" : "chip"}
              style={{ width: "100%" }}
              aria-label={`${n} out of 5`}
            >
              {n}
            </button>
          </form>
        ))}
      </div>

      <div className="row">
        <span className="muted" style={{ fontSize: 11 }}>Not satisfied</span>
        <span className="muted" style={{ fontSize: 11 }}>Very satisfied</span>
      </div>

      {score !== null && (
        <span className="muted" style={{ fontSize: 12 }}>
          Rated {score} of 5. You can change it. Your latest rating shows on Reports.
        </span>
      )}
    </div>
  );
}
