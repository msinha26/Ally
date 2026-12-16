"use client";

import { useState } from "react";
import { LearningRow } from "../me/Controls";

/* The "What Ally has learned" list, paginated: PM 2026-12-16 - "Allow
   pagination after max 3 entries." The first page shows at most 3 rows;
   "Show more" reveals the next page of 3, and so on, until the list is
   exhausted. */
export const LEARNINGS_PAGE = 3;

export interface LearningItem {
  id: string;
  statement: string;
  source: string;
  at?: string | null;
}

export function LearningsList({ learnings }: { learnings: LearningItem[] }) {
  const [pages, setPages] = useState(1);
  const visible = learnings.slice(0, pages * LEARNINGS_PAGE);
  const remaining = learnings.length - visible.length;

  return (
    <>
      {visible.map((l) => (
        <LearningRow key={l.id} id={l.id} statement={l.statement} source={l.source} at={l.at ?? null} />
      ))}
      {remaining > 0 && (
        <button
          type="button"
          className="chip"
          style={{ minHeight: 36, fontSize: 12, alignSelf: "flex-start" }}
          onClick={() => setPages((p) => p + 1)}
        >
          Show more ({remaining} more)
        </button>
      )}
    </>
  );
}
