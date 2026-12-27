"use client";

import { useEffect, useState } from "react";
import { applyPendingProgress, segmentWidth, type PlanCat, type PlanDelta } from "./progress";

/**
 * The plan's header: the count, the All / To do / Done filter, and the
 * progress bar (PM 2026-12-21, with the reference).
 *
 * THE FILTER IS A VIEW, NOT A FETCH. It writes `data-filter` on the plan
 * wrapper and the stylesheet hides the rows it is not showing - so no
 * row is unmounted, a date half-typed into one is still there when the
 * filter comes back, and nothing is asked of the server. Every step's
 * own toggle, rename, date, remove and add posts exactly what it posted
 * before.
 *
 * The five-segment bar is the reference's; it fills proportionally, so
 * 2 of 4 is two and a half segments rather than a lie rounded to two.
 */
const FILTERS = [
  ["all", "All"],
  ["todo", "To do"],
  ["done", "Done"],
] as const;

export type { PlanCat } from "./progress";

export function PlanHeader({ done, total, cats }: { done: number; total: number; cats: PlanCat[] }) {
  const [filter, setFilter] = useState<"all" | "todo" | "done">("all");
  /* PM 2026-12-27: "when user deletes all the done to-do tasks, the coloured
     portion of the top milestone line must be uncoloured immediately. It
     takes time."

     done/total/cats are the SERVER's, and the rows above are optimistic -
     so the rows went and the bar stayed lit for as long as the action took
     to write and revalidate, once per deleted item. Each row now announces
     what it just did and withdraws it when its action settles, so a failed
     delete takes its guess back rather than leaving the bar wrong. Nothing
     is fetched and nothing is stored: these are held only while the server
     catches up. */
  const [pending, setPending] = useState<Map<number, PlanDelta>>(() => new Map());
  useEffect(() => {
    const onProgress = (e: Event) => {
      const d = (e as CustomEvent<PlanDelta & { id: number; release?: boolean }>).detail;
      if (!d || typeof d.id !== "number") return;
      setPending((prev) => {
        const next = new Map(prev);
        if (d.release) next.delete(d.id);
        else next.set(d.id, { group: d.group, done: d.done, total: d.total });
        return next;
      });
    };
    window.addEventListener("ally:plan-progress", onProgress);
    return () => window.removeEventListener("ally:plan-progress", onProgress);
  }, []);

  /* The server's numbers plus whatever has not landed yet - the arithmetic
     is in ./progress.ts so it can be tested on its own. */
  const { done: shownDone, total: shownTotal, cats: shownCats } =
    applyPendingProgress({ done, total, cats }, pending.values());
  /* Milestone bar (PM 2026-12-23): ONE horizontal line, one sub-segment per
     CATEGORY (not per to-do) - so it never wraps into several lines. A
     segment fills by its category's own progress and clicking it navigates
     to that category's section on the screen. */
  const goTo = (group: string) => {
    document.getElementById(`pl-sec-${group}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /* A section's ADD switches the view back to All (a fresh task is a to-do
     and would be hidden under the Done filter); keep the pill in step. */
  useEffect(() => {
    const onFilter = (e: Event) => {
      const v = (e as CustomEvent<string>).detail;
      if (v === "all" || v === "todo" || v === "done") setFilter(v);
    };
    window.addEventListener("ally:plan-filter", onFilter);
    return () => window.removeEventListener("ally:plan-filter", onFilter);
  }, []);

  return (
    <header className="pl-head">
      <h1 className="pl-title">Your settle-in plan</h1>

      <div className="pl-meta">
        <span className="pl-count">{shownDone} of {shownTotal} done</span>
        <div className="pl-pills" role="tablist" aria-label="Filter tasks">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={filter === key ? "pl-pill is-active" : "pl-pill"}
              onClick={() => {
                setFilter(key);
                /* The wrapper is the plan page's own root; the stylesheet
                   reads this attribute. Written here rather than held in
                   React state on the page, because the page is a SERVER
                   component - this is the one bit of it that is not. */
                document.querySelector(".pl")?.setAttribute("data-filter", key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="pl-bar" role="group" aria-label={`${shownDone} of ${shownTotal} done - one segment per category`}>
        {shownCats.map((c) => (
          <button
            type="button"
            key={c.group}
            className="pl-seg"
            aria-label={`Go to ${c.label}: ${c.done} of ${c.total} done`}
            title={c.label}
            onClick={() => goTo(c.group)}
          >
            <span style={{ width: segmentWidth(c) }} />
          </button>
        ))}
      </div>
    </header>
  );
}
