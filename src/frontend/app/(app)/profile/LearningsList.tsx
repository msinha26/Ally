"use client";

import { useState } from "react";
import { LearningRow } from "../me/Controls";

/* The "What Ally has learned" list, paginated: PM 2026-12-16 - "Allow
   pagination after max 3 entries." The first page shows at most 3 rows;
   pages navigate left and right with a ‹ 1 2 3 › pager, until the list is
   exhausted. */
export const LEARNINGS_PAGE = 3;

export interface LearningItem {
  id: string;
  statement: string;
  source: string;
  at?: string | null;
}

export function LearningsList({ learnings }: { learnings: LearningItem[] }) {
  /* PM 2026-12-16: pagination is a pager - ‹ 1 2 3 › - so the person can
     navigate left and right across pages, not just forward. */
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(learnings.length / LEARNINGS_PAGE));
  const current = Math.min(page, totalPages);
  const visible = learnings.slice((current - 1) * LEARNINGS_PAGE, current * LEARNINGS_PAGE);

  return (
    <>
      {visible.map((l) => (
        <LearningRow key={l.id} id={l.id} statement={l.statement} source={l.source} at={l.at ?? null} />
      ))}
      {totalPages > 1 && (
        <div className="pager" role="navigation" aria-label="Learn more pages" style={{ display: "flex", gap: 6, alignItems: "center", alignSelf: "flex-start" }}>
          <button
            type="button"
            className="chip"
            style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
            disabled={current <= 1}
            aria-label="Previous page"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            ‹
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              className="chip"
              aria-current={n === current ? "page" : undefined}
              aria-label={`Page ${n}`}
              style={{
                minHeight: 32, fontSize: 13, padding: "0 10px",
                fontWeight: n === current ? 700 : 400,
                borderColor: n === current ? "var(--accent)" : "var(--border)",
              }}
              onClick={() => setPage(n)}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
            disabled={current >= totalPages}
            aria-label="Next page"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            ›
          </button>
        </div>
      )}
    </>
  );
}
