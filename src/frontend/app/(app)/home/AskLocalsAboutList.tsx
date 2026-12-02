"use client";

/* "Questions about this list? Ask locals" (item 8).

   A displayed list is where a question actually arises, so the way to reach
   people sits under the list rather than only on an answer screen. Tapping it
   is the consent to notify: nothing happens until then (R-03, PRD 8.7). */

import { askLocalsAboutListAction } from "@/lib/actions";

export function AskLocalsAboutList({ question }: { question: string }) {
  return (
    <form action={askLocalsAboutListAction} style={{ marginTop: 2 }}>
      <input type="hidden" name="question" value={question} />
      <button
        type="submit"
        style={{
          font: "inherit", fontSize: 13, color: "var(--accent-deep)", background: "none",
          border: "none", padding: "6px 0", cursor: "pointer", minHeight: 36, textAlign: "left",
        }}
      >
        Questions about this list? Ask locals
      </button>
    </form>
  );
}
