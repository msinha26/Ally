"use client";

import { surveyAction } from "@/lib/actions";

/** One question per card, answerable independently. 1 to 5 taps (R-31). */
export function SettledCard({
  part, question, dayIndex, score,
}: {
  part: string;
  question: string;
  dayIndex: number;
  score: number | null;
}) {
  return (
    <div className={score === null ? "card" : "card flat"} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ fontSize: 15, lineHeight: 1.5 }}>{question}</span>

      <div style={{ display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <form key={n} action={surveyAction} style={{ flex: 1 }}>
            <input type="hidden" name="instrument" value="settled" />
            <input type="hidden" name="part" value={part} />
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
        <span className="muted" style={{ fontSize: 11 }}>Not at all</span>
        <span className="muted" style={{ fontSize: 11 }}>Completely</span>
      </div>

      {score !== null && (
        <span className="muted" style={{ fontSize: 12 }}>
          Answered. You can change it.
        </span>
      )}
    </div>
  );
}

/** Asked after onboarding and at day 90 only. Never weekly (R-31). */
export function NpsCard() {
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong className="h2">One last question</strong>
      <span style={{ fontSize: 15, lineHeight: 1.5 }}>
        How likely are you to recommend Ally to someone moving to a new city?
      </span>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {Array.from({ length: 11 }, (_, n) => (
          <form key={n} action={surveyAction} style={{ flex: "1 1 36px" }}>
            <input type="hidden" name="instrument" value="nps" />
            <input type="hidden" name="dayIndex" value="90" />
            <input type="hidden" name="score" value={n} />
            <button type="submit" className="chip" style={{ width: "100%", minHeight: 40, padding: 0 }}>
              {n}
            </button>
          </form>
        ))}
      </div>

      <div className="row">
        <span className="muted" style={{ fontSize: 11 }}>Not at all likely</span>
        <span className="muted" style={{ fontSize: 11 }}>Extremely likely</span>
      </div>
    </div>
  );
}
