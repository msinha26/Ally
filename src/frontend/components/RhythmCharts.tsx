/* "Your progress", inline on the Rhythm screen (item 19).

   It replaced a link to another screen, so it has to be readable at a glance
   and has to be about the rhythm: slots across the week, how many Ally writes
   to a calendar, and how long the rhythm has stood. No settle-in figure — that
   is the plan screen's progress bar, and one thing with two numbers is worse
   than one number.

   Hand-rolled SVG: three small charts do not justify a charting library, and
   the numbers are repeated as text so nothing is carried by the picture alone. */

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function RhythmCharts({
  perWeekday, withCalendar, total, streakWeeks,
}: {
  perWeekday: number[];
  withCalendar: number;
  total: number;
  streakWeeks: number;
}) {
  const peak = Math.max(1, ...perWeekday);
  const reminderOnly = total - withCalendar;

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="row" style={{ alignItems: "baseline" }}>
        <strong className="h2">Your progress</strong>
        <span className="muted" style={{ fontSize: 12 }}>your rhythm, this month</span>
      </div>

      {total === 0 ? (
        <span className="muted" style={{ fontSize: 14 }}>
          Nothing in your week yet. Add a slot above and this fills in.
        </span>
      ) : (
        <>
          {/* ---- 1. slots across the week ---- */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="label" style={{ margin: 0 }}>Across your week</span>
            <svg viewBox="0 0 280 72" width="100%" height="72" aria-hidden="true" style={{ overflow: "visible" }}>
              {perWeekday.map((n, d) => {
                const h = n === 0 ? 2 : Math.round((n / peak) * 44);
                return (
                  <g key={d}>
                    <rect
                      x={d * 40 + 8}
                      y={52 - h}
                      width={24}
                      height={h}
                      rx={4}
                      fill={n === 0 ? "var(--border)" : "var(--accent-mid)"}
                    />
                    <text
                      x={d * 40 + 20}
                      y={66}
                      textAnchor="middle"
                      fontSize="9"
                      fill="var(--ink-muted)"
                    >
                      {DAY[d].slice(0, 1)}
                    </text>
                  </g>
                );
              })}
            </svg>
            <span className="muted" style={{ fontSize: 12 }}>
              {perWeekday
                .map((n, d) => (n > 0 ? `${DAY[d]} ${n}` : null))
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          {/* ---- 2. how Ally reminds you ---- */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="label" style={{ margin: 0 }}>How you&apos;re reminded</span>
            <svg viewBox="0 0 280 14" width="100%" height="14" aria-hidden="true">
              <rect x="0" y="0" width="280" height="14" rx="7" fill="var(--border)" />
              {withCalendar > 0 && (
                <rect
                  x="0" y="0" rx="7"
                  width={Math.max(14, Math.round((withCalendar / total) * 280))}
                  height="14"
                  fill="var(--safe-ink, var(--accent-deep))"
                />
              )}
            </svg>
            <span className="muted" style={{ fontSize: 12 }}>
              {withCalendar} of {total} in your calendar
              {reminderOnly > 0 && ` · ${reminderOnly} reminder only`}
            </span>
          </div>

          {/* ---- 3. how long it has stood ---- */}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="label" style={{ margin: 0 }}>Weeks with a rhythm</span>
            <strong
              style={{
                fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 32, lineHeight: 1.1,
                color: "var(--accent-deep)",
              }}
            >
              {streakWeeks}
            </strong>
            <span className="muted" style={{ fontSize: 12 }}>
              Counted from your arrival, not from attendance: Ally doesn&apos;t ask whether you went.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
