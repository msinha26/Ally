"use client";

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
 * marked done, so the bar says WHERE you are, not just how far - which
 * is what made the "most urgent first" caption unnecessary: the order is
 * visible rather than described.
 *
 * PM rule 2026-12-09, verbatim: "When the different subsections in the
 * milestone are clicked one at a time, the correesponding questions
 * which belong to the subsection must be displayed. This means that in
 * the screen only those questions should be displayed which belong to
 * selected subsections. By default, when user lands on the screen the
 * 1st subsection must be selected. When a subsection is selected it
 * will be slightly dark grayed." The subsections are now BUTTONS: the
 * bar's segment and its label both select the section, and the parent
 * shows only that section's questions. The SELECTED subsection is
 * slightly dark grayed (a faint dark wash behind its label), so it is
 * not colour alone that says which one is showing - and a finished
 * section still reads green through its fill.
 *
 * Partly-done is shown as a partly-filled segment rather than rounded to
 * done or not-done: three of four finished is not "nearly all of it" and
 * not "nothing".
 */

export function MilestoneBar({
  sections,
  selectedKey,
  onSelect,
}: {
  sections: Array<{ key: string; label: string; done: number; total: number }>;
  /** Which subsection is showing (PM 2026-12-09), or null for the old
   *  display-only bar. */
  selectedKey?: string | null;
  /** Present when the subsections are clickable; each tap shows that
   *  subsection's questions only. */
  onSelect?: (key: string) => void;
}) {
  const steps = sections.filter((s) => s.total > 0);
  if (steps.length === 0) return null;
  const all = steps.reduce((n, s) => n + s.total, 0);
  const clickable = typeof onSelect === "function";
  const isSelected = (key: string) => selectedKey === key;

  /* The bar itself stays one picture for screen readers; each segment
     is a button when the subsections are clickable, so a tap works on
     the bar and not only on the small label below it. */
  const barProps = (s: { key: string; label: string }) =>
    clickable
      ? {
          type: "button" as const,
          onClick: () => onSelect!(s.key),
          "aria-pressed": isSelected(s.key),
          title: s.label,
          style: { padding: 0, border: "none", background: "none", cursor: "pointer" } as never,
        }
      : {};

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
          const seg = (
            <span
              key={s.key}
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
          return clickable ? (
            <button key={s.key} {...barProps(s)} style={{ flex: s.total / all, display: "block" }}>
              {seg}
            </button>
          ) : seg;
        })}
      </div>
      <div style={{ display: "flex", gap: 3, fontSize: 10.5, lineHeight: 1.3 }}>
        {steps.map((s) =>
          clickable ? (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelect!(s.key)}
              aria-pressed={isSelected(s.key)}
              style={{
                flex: s.total / all, minWidth: 0,
                fontFamily: "inherit", fontSize: "inherit", lineHeight: "inherit",
                textAlign: "left", cursor: "pointer",
                padding: "4px 6px", borderRadius: 6, border: "none",
                /* The selected subsection is SLIGHTLY DARK GRAYED (PM
                   2026-12-09): a faint dark wash, not a heavy fill, so it
                   reads as pressed without shouting. */
                background: isSelected(s.key) ? "rgba(0,0,0,0.07)" : "none",
                color: s.done === s.total ? "var(--done-ink)" : "var(--ink-muted)",
                fontWeight: isSelected(s.key) ? 600 : 400,
                overflow: "hidden",
                textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}
            >
              {s.label}
            </button>
          ) : (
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
          )
        )}
      </div>
    </div>
  );
}
