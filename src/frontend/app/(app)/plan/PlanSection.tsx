"use client";

import { useState, type DragEvent } from "react";
import { planMoveStepAction } from "@/lib/actions";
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
            Source: {i.source.name}, last checked {i.source.lastCheckedAt}. Kept by {i.ownerName}.
          </span>
        </div>
      ))}
      {steps.map((s) => (
        <PlanStepRow key={s.id} step={s} />
      ))}
      {steps.length === 0 && info.length === 0 && (
        <p className="muted" style={{ fontSize: 12, margin: 0, padding: "2px 2px 6px" }}>
          Nothing here yet — drag an item here to file it under this section.
        </p>
      )}
    </div>
  );
}
