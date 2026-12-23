"use client";

import { useEffect, useState } from "react";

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

export interface PlanCat { group: string; label: string; done: number; total: number }

export function PlanHeader({ done, total, cats }: { done: number; total: number; cats: PlanCat[] }) {
  const [filter, setFilter] = useState<"all" | "todo" | "done">("all");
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
        <span className="pl-count">{done} of {total} done</span>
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

      <div className="pl-bar" role="group" aria-label={`${done} of ${total} done - one segment per category`}>
        {cats.map((c) => (
          <button
            type="button"
            key={c.group}
            className="pl-seg"
            aria-label={`Go to ${c.label}: ${c.done} of ${c.total} done`}
            title={c.label}
            onClick={() => goTo(c.group)}
          >
            <span style={{ width: c.total > 0 ? `${Math.round((c.done / c.total) * 100)}%` : "0%" }} />
          </button>
        ))}
      </div>
    </header>
  );
}
