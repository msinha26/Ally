/* The rhythm, day by day (item 41).

   Date and weekday along the axis, done against missed, and only rhythm
   slots - the settle-in plan has its own progress bar and does not belong
   here. Today plus the six days before it; the arrows page back a week at a
   time.

   THREE outcomes, not two. A day the person has not marked is drawn as
   outstanding, never as missed: a day is missed only when the person said
   so (the follow-up email after the slot), and a bar that said "missed"
   when nobody said so would be a stated fact with no source behind it
   (PRD 8.1). */

"use client";

import { useState } from "react";
import type { RhythmDay } from "@/lib/store";
import { MarkDay } from "./MarkDay";

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthDay(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(d)} ${MONTH[Number(m) - 1]}`;
}

export function RhythmProgress({
  days: initialDays, weeksBack: initialWeeksBack,
}: {
  days: RhythmDay[];
  weeksBack: number;
  /** Kept in the props for callers, but the arrows no longer navigate:
      PM 2026-12-24 - they fetch the week from /api/rhythm/week and swap
      only this container, so the page never reloads. */
  basePath?: string;
}) {
  /* The week shown, held locally: arrow presses re-fetch the container's
     data from the database and re-render just this card. */
  const [days, setDays] = useState<RhythmDay[]>(initialDays);
  const [weeksBack, setWeeksBack] = useState(initialWeeksBack);
  const [loading, setLoading] = useState(false);

  async function showWeek(next: number) {
    if (next < 0 || next === weeksBack || loading) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/rhythm/week?weeksBack=${next}`);
      if (!r.ok) return;
      const d = (await r.json()) as { days?: RhythmDay[] };
      if (Array.isArray(d.days)) {
        setDays(d.days);
        setWeeksBack(next);
      }
    } catch {
      /* A failed fetch leaves the current week on screen. */
    } finally {
      setLoading(false);
    }
  }
  const peak = Math.max(1, ...days.map((d) => d.occurrences.length));
  const totalDone = days.reduce((a, d) => a + d.done, 0);
  const totalMissed = days.reduce((a, d) => a + d.missed, 0);
  const totalOpen = days.reduce((a, d) => a + d.unmarked, 0);
  const range = `${monthDay(days[0].date)} – ${monthDay(days[6].date)}`;

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <div>
          <strong className="h2">Your progress</strong>
          <span className="meta" style={{ display: "block" }}>{range}</span>
        </div>
        <span style={{ display: "flex", gap: 6 }}>
          {/* PM 2026-12-24: buttons, not links - the arrows swap only this
              card's content (fetched from /api/rhythm/week, i.e. the
              database); the page itself must not refresh. */}
          <button
            type="button"
            className="chip"
            aria-label="Show the previous seven days"
            disabled={loading}
            onClick={() => showWeek(weeksBack + 1)}
            style={{ minHeight: 38, minWidth: 44 }}
          >
            ←
          </button>
          <button
            type="button"
            className="chip"
            aria-label="Show the next seven days"
            aria-disabled={weeksBack === 0}
            disabled={loading || weeksBack === 0}
            onClick={() => showWeek(weeksBack - 1)}
            style={{ minHeight: 38, minWidth: 44, opacity: weeksBack === 0 ? 0.4 : 1 }}
          >
            →
          </button>
        </span>
      </div>

      {/* ---- the chart ---- */}
      <div
        className="scroll-x"
        style={{ display: "flex", gap: 6, alignItems: "flex-end", paddingTop: 4 }}
      >
        {days.map((d) => {
          const unit = 56 / peak;
          return (
            <div
              key={d.date}
              style={{ flex: "1 1 0", minWidth: 40, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "100%", maxWidth: 34, height: 60, display: "flex",
                  flexDirection: "column-reverse", gap: 2, justifyContent: "flex-start",
                }}
              >
                {Array.from({ length: d.done }).map((_, i) => (
                  <span key={`d${i}`} style={{ height: unit, borderRadius: 3, background: "var(--safe-ink)" }} />
                ))}
                {Array.from({ length: d.missed }).map((_, i) => (
                  <span key={`m${i}`} style={{ height: unit, borderRadius: 3, background: "var(--danger)" }} />
                ))}
                {Array.from({ length: d.unmarked }).map((_, i) => (
                  <span key={`u${i}`} style={{ height: unit, borderRadius: 3, background: "var(--border-strong)" }} />
                ))}
                {d.occurrences.length === 0 && (
                  <span style={{ height: 3, borderRadius: 3, background: "var(--border)" }} />
                )}
              </span>

              <span
                style={{
                  fontSize: 11, lineHeight: 1.25, textAlign: "center",
                  color: d.isToday ? "var(--accent-deep)" : "var(--ink-muted)",
                  fontWeight: d.isToday ? 600 : 400,
                }}
              >
                {d.weekdayShort}
                <span style={{ display: "block" }}>{d.dayOfMonth}</span>
              </span>
            </div>
          );
        })}
      </div>

      {/* ---- the same numbers as text ---- */}
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12 }}>
        <Key colour="var(--safe-ink)" label={`${totalDone} done`} />
        <Key colour="var(--danger)" label={`${totalMissed} missed`} />
        <Key colour="var(--border-strong)" label={`${totalOpen} not marked`} />
      </div>

      {/* ---- the days themselves, where the marking happens ---- */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {days.filter((d) => d.occurrences.length > 0).length === 0 ? (
          <span className="muted" style={{ fontSize: 13 }}>
            Nothing in your rhythm fell in these seven days.
          </span>
        ) : (
          days
            .filter((d) => d.occurrences.length > 0)
            .map((d) => (
              <div key={d.date} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="label" style={{ margin: 0 }}>
                  {d.weekdayShort} {monthDay(d.date)}{d.isToday ? " · today" : ""}
                </span>
                {d.occurrences.map((o) => (
                  <MarkDay
                    key={`${d.date}-${o.slotId}`}
                    slotId={o.slotId}
                    date={d.date}
                    title={o.title}
                    startTime={o.startTime}
                    outcome={o.outcome}
                  />
                ))}
              </div>
            ))
        )}
      </div>

      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        After a slot&apos;s end time passes, Ally emails you one &ldquo;did you make it?&rdquo;
        - answer it and the day counts as done or missed here. A day you leave unanswered counts
        as neither kept nor missed.
      </span>
    </div>
  );
}

function Key({ colour, label }: { colour: string; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: colour }} />
      <span className="muted">{label}</span>
    </span>
  );
}
