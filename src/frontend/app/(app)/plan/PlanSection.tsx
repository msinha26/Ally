"use client";

import { useOptimistic, useState, useTransition, type DragEvent } from "react";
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
   end of the section it was dropped on (store.movePlanStepToGroup).
   EXCEPT an empty "Formalities": it sits directly under the Getting-around
   card and must not show there - no heading, no ADD, no "Nothing here
   yet" - until it has a task of its own. */
export function PlanSection({
  label, group, steps, info,
}: {
  label: string;
  group: string;
  steps: Step[];
  info: InfoCard[];
}) {
  const [over, setOver] = useState(false);
  /* PM 2026-12-24: ADD must feel instant. The new row is appended
     OPTIMISTICALLY the moment the + is tapped while planAddCustomAction
     runs in a transition; the revalidated props replace it when they land. */
  const [, startTransition] = useTransition();
  const [added, applyAdded] = useOptimistic<Step[], Step>([], (cur, s) => [...cur, s]);

  /* An empty Formalities section is not rendered at all: it would sit
     straight below the Getting-around card as a heading, an ADD and a
     "Nothing here yet" line. */
  if (group === "formalities" && steps.length === 0 && info.length === 0) return null;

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
      id={`pl-sec-${group}`}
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
      {/* The section's own head: the label in small caps (PM 2026-12-21). */}
      <div className="pl-section-head">
        <h2 className="pl-section-label">{label}</h2>
      </div>

      <div className="pl-stack">
        {/* The Getting-around card and a to-do share ONE surface (PM
            2026-12-21: "Include colors the way it is in getting around
            card, in the to do item card") - the same warm off-white, the
            same hairline, the same soft shadow. */}
        {steps.map((s) => (
          <PlanStepRow key={s.id} step={s} />
        ))}
        {added.map((s) => (
          <PlanStepRow key={s.id} step={s} />
        ))}
        {/* PM 2026-12-23: the guide card (e.g. "Getting around") renders
            LAST in its section - no to-do card or button ever appears
            after it. */}
        {info.map((i) => (
          <article key={i.id} className="pl-card pl-guide">
            <h3 className="pl-guide-title">{i.title}</h3>
            <div className="pl-guide-copy">{i.bodyMd}</div>
            <p className="pl-task-date" style={{ marginTop: 12 }}>
              {/* PM 2026-12-17: "Kept by ..." is removed from the source line. */}
              Source: {i.source.name}, last checked {i.source.lastCheckedAt}.
            </p>
          </article>
        ))}
      </div>

      {steps.length === 0 && added.length === 0 && info.length === 0 && (
        <p className="pl-helper" style={{ marginTop: 12 }}>
          Nothing here yet - add an item here to file it under this section.
        </p>
      )}

      {/* PM 2026-12-17: an ADD button after the LAST to-do item of every
          category - one click and a new task appears within this section,
          ABOVE the ADD button (its name is then edited inline in the
          row): the store appends the task at the end of the group, and
          the button sits below the stack, so the new row lands on it.

          EXCEPT "GETTING AROUND" (PM 2026-12-21: "There must be no ADD
          after 'Getting around' section in Plan screen"). That section is
          the one that carries Ally's own fetched city content - how the
          metro, the buses and the autos work here, with the source and
          the date it was last checked. It is something to READ, not a
          to-do list of your own, and an ADD under it invited a task into
          a section that holds none. Everything a person wants to add
          about getting around has a category that takes it. */}
      {group !== "transport" && (
        <form
          action={(fd) => {
            applyAdded({
              id: `tmp-${Date.now()}`, group, title: "New task", custom: true,
              status: "todo", targetDate: null, createdAt: new Date().toISOString(),
              completedAt: null, hint: null, reorderNote: null, bodyMd: "",
              phoneNumbers: [], officialLinks: [],
              source: { name: "You", lastCheckedAt: new Date().toISOString().slice(0, 10), stale: false },
              ownerName: "you",
            });
            startTransition(() => planAddCustomAction(fd));
          }}
          style={{ display: "flex", marginTop: 12 }}
          onSubmit={() => {
            /* A new task is a TO DO: if the All / To do / Done filter is
               on "Done" the fresh row would be hidden by CSS and the tap
               would look like it did nothing. Switch the view back to All
               so the new row is visible above this button; the header's
               pill follows via the event it listens for. */
            document.querySelector(".pl")?.setAttribute("data-filter", "all");
            window.dispatchEvent(new CustomEvent("ally:plan-filter", { detail: "all" }));
          }}
        >
          <input type="hidden" name="title" value="New task" />
          <input type="hidden" name="group" value={group} />
          <button type="submit" className="pl-add" aria-label={`Add a task to ${label}`}>
            <span aria-hidden="true">+</span> ADD
          </button>
        </form>
      )}
    </div>
  );
}
