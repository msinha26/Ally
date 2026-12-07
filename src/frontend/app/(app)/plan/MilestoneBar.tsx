/* The plan's progress, divided the way the plan itself is.
 *
 * PM 2026-12-07: "Within that grayed milestone line can be subdivided or
 * delimited into different sections. First could be housing ... And as and
 * when the user completes, like it says done or marks it as done, so it
 * can change to green ... We don't need to write at the top that the
 * urgent thing first or not first. It should be intuitive enough."
 *
 * One segment per section of the plan, in the plan's own order, each as
 * wide as the share of steps it holds. A segment fills as its steps are
 * marked done, so the bar says WHERE you are, not just how far - which is
 * what made the "most urgent first" caption unnecessary: the order is
 * visible rather than described.
 *
 * Partly-done is shown as a partly-filled segment rather than rounded to
 * done or not-done: three of four finished is not "nearly all of it" and
 * not "nothing".
 */
export function MilestoneBar({
  sections,
}: {
  sections: Array<{ key: string; label: string; done: number; total: number }>;
}) {
  const steps = sections.filter((s) => s.total > 0);
  if (steps.length === 0) return null;
  const all = steps.reduce((n, s) => n + s.total, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div
        role="img"
        aria-label={steps.map((s) => `${s.label}: ${s.done} of ${s.total} done`).join(". ")}
        style={{ display: "flex", gap: 3, height: 10 }}
      >
        {steps.map((s) => {
          const filled = s.total === 0 ? 0 : Math.round((s.done / s.total) * 100);
          const complete = s.done === s.total;
          return (
            <span
              key={s.key}
              title={`${s.label} — ${s.done} of ${s.total} done`}
              style={{
                flex: s.total / all,
                background: "var(--neutral-bg)",
                borderRadius: 999,
                overflow: "hidden",
                /* A finished section is outlined as well as filled, so it
                   is not colour alone that says "done" (accessibility). */
                boxShadow: complete ? "inset 0 0 0 1px var(--done-line)" : "none",
              }}
            >
              <span
                style={{
                  display: "block", height: "100%", width: `${filled}%`,
                  background: complete ? "var(--done)" : "var(--accent-mid)",
                  borderRadius: 999,
                  transition: "width 200ms ease-out",
                }}
              />
            </span>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 3, fontSize: 10.5, lineHeight: 1.3 }}>
        {steps.map((s) => (
          <span
            key={s.key}
            className="muted"
            style={{
              flex: s.total / all, minWidth: 0, overflow: "hidden",
              textOverflow: "ellipsis", whiteSpace: "nowrap",
              color: s.done === s.total ? "var(--done-ink)" : "var(--ink-muted)",
            }}
          >
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}
