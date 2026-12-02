"use client";

/* The one way to reach people, and it looks and reads the same everywhere.

   ONE per screen (item 32). It used to appear twice on Home, once per plan
   step, and as "Ask locals anyway" on results — three wordings and three
   shapes for one action, which made it read as a dead end rather than the
   offer it is.

   Tapping it IS the consent to notify. Nobody is contacted before it
   (R-03, PRD 8.7), which is why it is a button and never a side effect. */

import { askLocalsAboutListAction } from "@/lib/actions";

export const ASK_LOCALS_LABEL = "Ask locals instead";

function Icon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 20a5 5 0 0 0-10 0" />
      <circle cx="12" cy="9" r="3.2" />
      <path d="M3.5 18a4 4 0 0 1 3-3.4M20.5 18a4 4 0 0 0-3-3.4" />
    </svg>
  );
}

/**
 * `question` is what the locals will be asked. The caller supplies it because
 * only the caller knows what the person was looking at.
 */
export function AskLocalsCta({
  question, note,
}: {
  question: string;
  /** One line under the button, when the screen needs to say who gets asked. */
  note?: string;
}) {
  return (
    <form
      action={askLocalsAboutListAction}
      style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}
    >
      <input type="hidden" name="question" value={question} />
      <button type="submit" className="btn2" style={{ gap: 10, minWidth: 220 }}>
        <Icon />
        {ASK_LOCALS_LABEL}
      </button>
      {note && (
        <span className="muted" style={{ fontSize: 12 }}>{note}</span>
      )}
    </form>
  );
}
