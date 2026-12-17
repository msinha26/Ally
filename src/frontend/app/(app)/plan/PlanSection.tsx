"use client";

import { useState, type DragEvent } from "react";
import { planAddCustomAction, planMoveStepAction } from "@/lib/actions";
import { PlanStepRow } from "./PlanStepRow";
import type { Step } from "./PlanStepRow";

interface InfoCard {
  id: string;
  title: string;
  bodyMd: string;
  source: { name: string; lastCheckedAt: string };
  ownerName: string;
}

/* One plan section as a DROP TARGET. PM 2026-12-16: "When any plan item is
   added, ensure that it can be dragged up to any of the sections and
   placed." Every section renders - even an empty one, which says so - so
   there is always a section to drop onto; the drop lands the item at the
   end of the section it was dropped on (store.movePlanStepToGroup). */
export function PlanSection({
  label, group, steps, info,
}: {
  label: string;
  group: string;
  steps: Step[];
  info: InfoCard[];
}) {
  const [over, setOver] = useState(false);

  async function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    const stepId = e.dataTransfer.getData("text/plan-step") || e.dataTransfer.getData("text/plain");
    /* Dropping onto the item's own section changes nothing. */
    if (!stepId || steps.some((s) => s.id === stepId)) return;
    const fd = new FormData();
    fd.set("stepId", stepId);
    fd.set("group", group);
    await planMoveStepAction(fd);
  }

  return (
    <div
      className="section"
      style={over
        ? { outline: "2px dashed var(--accent)", outlineOffset: 4, borderRadius: 12 }
        : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/plan-step")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        }
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false); }}
      onDrop={drop}
    >
      <p className="label">{label}</p>
      {info.map((i) => (
        <div key={i.id} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{i.title}</strong>
          <span style={{ fontSize: 13, lineHeight: 1.6 }}>{i.bodyMd}</span>
          <span className="muted" style={{ fontSize: 12 }}>
            {/* PM 2026-12-17: "Kept by ..." is removed from the source line. */}
            Source: {i.source.name}, last checked {i.source.lastCheckedAt}.
          </span>
        </div>
      ))}
      {steps.map((s) => (
        <PlanStepRow key={s.id} step={s} />
      ))}
      {/* PM 2026-12-17: an ADD button after the LAST to-do item of every
          category - one click and a new task appears within this section
          (its name is then edited inline in the row). */}
      <form action={planAddCustomAction} style={{ display: "flex", alignSelf: "flex-start" }}>
        <input type="hidden" name="title" value="New task" />
        <input type="hidden" name="group" value={group} />
        <button
          type="submit"
          className="chip"
          aria-label={`Add a task to ${label}`}
          style={{ minHeight: 32, fontSize: 12 }}
        >
          + ADD
        </button>
      </form>
      {steps.length === 0 && info.length === 0 && (
        <p className="muted" style={{ fontSize: 12, margin: 0, padding: "2px 2px 6px" }}>
          Nothing here yet - drag an item here to file it under this section.
        </p>
      )}
    </div>
  );
}
