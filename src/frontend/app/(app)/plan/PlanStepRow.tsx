"use client";

import { useState } from "react";
import { planStepAction } from "@/lib/actions";

interface Step {
  id: string;
  title: string;
  status: "todo" | "done" | "skipped" | "not_relevant";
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

export function PlanStepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const isDone = step.status === "done";

  return (
    <div
      className={open ? "card" : "card flat"}
      style={{ padding: 0, borderColor: open ? "var(--accent)" : "var(--border)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center",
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
        <span style={{ fontSize: 12, color: isDone ? "var(--safe-ink)" : "var(--ink-muted)", whiteSpace: "nowrap" }}>
          {STATUS_TEXT[step.status]}
        </span>
      </button>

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

          {step.source.stale && (
            <span className="notice notice-warn" style={{ fontSize: 12 }}>
              This may be out of date. It is past its review date and has been flagged to{" "}
              {step.ownerName}.
            </span>
          )}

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
