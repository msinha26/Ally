"use client";

import { useState } from "react";
import { planDeleteStepAction, planStepAction, planTargetDateAction } from "@/lib/actions";
import { stamp } from "@/lib/when";

interface Step {
  id: string;
  title: string;
  status: "todo" | "done" | "skipped" | "not_relevant";
  /** The person's own "done by" date, or null. Never Ally's. */
  targetDate: string | null;
  hint: string | null;
  reorderNote: string | null;
  bodyMd: string;
  phoneNumbers: string[];
  officialLinks: Array<{ label: string; url: string }>;
  source: { name: string; lastCheckedAt: string; stale: boolean };
  ownerName: string;
}

/* "not_relevant" is still in the type, because rows already hold it, but
   nothing writes it any more: a step is Done or Skipped (item 16). */
const STATUS_TEXT: Record<Step["status"], string> = {
  todo: "To do",
  done: "Done",
  skipped: "Skipped",
  not_relevant: "Skipped",
};

/** "14 Dec" — short, because it sits beside the status on one line. */
function dayMonth(iso: string): string {
  const d = stamp(`${iso}T09:00:00+05:30`);
  return d.split(",")[0] ?? iso;
}

export function PlanStepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const isDone = step.status === "done";

  return (
    <div
      className={open ? "card" : "card flat"}
      style={{ padding: 0, borderColor: open ? "var(--accent)" : "var(--border)" }}
    >
      {/* PM rule 2026-12-09, verbatim: "Show a small 'x' clicking which
          user can delete the suggested to do item." A small x sits at the
          right edge of every to do row, next to the status; one tap and
          the item is gone from the plan. It is its own button OUTSIDE the
          row's toggle (a button cannot nest in a button), so the x deletes
          and never expands, and the expand area between the title and the
          x still toggles the card. */}
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          style={{
            flex: 1, minWidth: 0, display: "flex", justifyContent: "space-between", alignItems: "center",
            font: "inherit", fontSize: 14, color: "var(--ink)", background: "none", border: "none",
            padding: "12px 14px", minHeight: 48, cursor: "pointer", textAlign: "left", gap: 12,
          }}
        >
          <span style={{ minWidth: 0 }}>
            {/* No strikethrough on a done step (item 15): the status text on the
                right says it, and striking a step through reads as cancelled
                rather than finished. */}
            <strong
              style={{
                display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif",
                color: isDone ? "var(--ink-muted)" : "var(--ink)",
              }}
            >
              {step.title}
            </strong>
            {step.hint && !isDone && (
              <span style={{ fontSize: 12, color: "var(--warn-ink)" }}>{step.hint}</span>
            )}
            {step.reorderNote && (
              <span style={{ display: "block", fontSize: 12, color: "var(--accent-deep)" }}>
                {step.reorderNote}
              </span>
            )}
          </span>
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, whiteSpace: "nowrap" }}>
            <span style={{ fontSize: 12, color: isDone ? "var(--safe-ink)" : "var(--ink-muted)" }}>
              {STATUS_TEXT[step.status]}
            </span>
            {/* A date the person set, shown plainly and never as a warning:
                a passed date is not "overdue" (PM 2026-12-07 - the plan's
                own copy says timings are suggestions, not deadlines). */}
            {step.targetDate && !isDone && (
              <span className="muted" style={{ fontSize: 11 }}>by {dayMonth(step.targetDate)}</span>
            )}
          </span>
        </button>

        {/* The small x itself: small, quiet and clearly a button, with the
            row's title as its accessible name so a screen reader says what
            is being deleted. */}
        <form action={planDeleteStepAction} style={{ display: "flex" }}>
          <input type="hidden" name="stepId" value={step.id} />
          <button
            type="submit"
            aria-label={`Delete ${step.title}`}
            title="Remove this to do"
            style={{
              width: 34, minHeight: 48, fontSize: 15, lineHeight: 1, color: "var(--ink-muted)",
              background: "none", border: "none", borderLeft: "1px solid var(--border)",
              cursor: "pointer", padding: "0 12px", fontFamily: "inherit",
            }}
          >
            ✕
          </button>
        </form>
      </div>

      {open && (
        <div style={{ padding: "0 14px 14px", display: "flex", flexDirection: "column", gap: 10, fontSize: 13, lineHeight: 1.6 }}>
          <span>{step.bodyMd}</span>

          {step.phoneNumbers.length > 0 && (
            <span>
              <strong>Who to call: </strong>
              {step.phoneNumbers.map((n, i) => (
                <span key={n}>
                  {i > 0 && ", "}
                  <a href={`tel:${n.replace(/[^\d+]/g, "")}`}>{n}</a>
                </span>
              ))}
            </span>
          )}

          {step.officialLinks.length > 0 && (
            <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {step.officialLinks.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label}</a>
              ))}
            </span>
          )}

          {/* Every step shows where it came from (R-20). */}
          <span className="muted" style={{ fontSize: 12 }}>
            Source: {step.source.name}, last checked {step.source.lastCheckedAt}. Kept by{" "}
            {step.ownerName}.
          </span>

          {/* PM rule 2026-12-09, verbatim: "Remove this section" (screenshot:
              the yellow "This may be out of date. It is past its review
              date and has been flagged to Content team." warning under the
              Source line). The stale warning box is gone from the card: the
              source line above still says where a step came from and when
              it was last checked (R-20), and the review machinery behind the
              scenes keeps its stale flag untouched - only the on-screen
              warning section is removed. */}

          {/* Set or change the date YOU want this done by (PM
              2026-12-07). Optional, and clearing it is submitting an
              empty box. */}
          <form action={planTargetDateAction} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <input type="hidden" name="stepId" value={step.id} />
            <label style={{ fontSize: 12, color: "var(--ink-muted)", flex: 1, minWidth: 150 }}>
              Done by (optional)
              <input
                name="targetDate" type="date" defaultValue={step.targetDate ?? ""}
                style={{ display: "block", width: "100%", marginTop: 4, fontSize: 13, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)" }}
              />
            </label>
            <button type="submit" className="btn2" style={{ minHeight: 38, fontSize: 12.5 }}>
              {step.targetDate ? "Change" : "Set"}
            </button>
          </form>

          {/* Two CTAs, not three (item 16). "Not for me" and "Skip" were the
              same decision wearing two labels. */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(["done", "skipped"] as const).map((s) => (
              <form key={s} action={planStepAction} style={{ flex: 1, minWidth: 96 }}>
                <input type="hidden" name="stepId" value={step.id} />
                <input type="hidden" name="status" value={s} />
                <button
                  type="submit"
                  className={s === "done" ? "btn" : "btn2"}
                  style={{ width: "100%", minHeight: 40, fontSize: 13 }}
                  disabled={step.status === s}
                >
                  {s === "done" ? "Done" : "Skip"}
                </button>
              </form>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
