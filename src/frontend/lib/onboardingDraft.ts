/* The onboarding draft: 31 questions' worth of answers, kept alive across
   a remount.

   PM report 2026-12-07: the person answered question 9 and landed back on
   "What is your name?", question 1 of 31. Every answer lived in useState
   and nowhere else, so anything that remounted the page - a reload, a
   restored tab, the back/forward cache, a dev recompile - threw away all
   31 answers and started again. "Question 1 of 31" IS that empty state:
   31 is the untouched flow with nothing skipped.

   sessionStorage, not localStorage, and deliberately: this is a draft, it
   belongs to this tab and this sitting, and it must not outlive the
   browser session on a shared or family computer - onboarding answers
   include the private attributes (constitution rule 3). Cleared the
   moment the profile is saved. */

import type { Answers } from "@/lib/onboarding";

const DRAFT_KEY = "ally.onboarding.draft.v1";

type Draft = { answers: Answers; skipped: Record<string, boolean>; i: number };

const EMPTY_DRAFT: Draft = { answers: {}, skipped: {}, i: 0 };

/** The draft as last saved in this tab, or an empty one. Never throws:
    a browser with storage blocked, a private window, or a draft written
    by an older build must all start a clean flow rather than a blank
    screen. */
export function readDraft(): Draft {
  if (typeof window === "undefined") return EMPTY_DRAFT;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return EMPTY_DRAFT;
    const d = JSON.parse(raw) as Partial<Draft>;
    return {
      answers: d.answers && typeof d.answers === "object" ? d.answers : {},
      skipped: d.skipped && typeof d.skipped === "object" ? d.skipped : {},
      i: typeof d.i === "number" && d.i >= 0 ? d.i : 0,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function writeDraft(d: Draft): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* Storage full or blocked. The flow still works for as long as the
       component lives; losing the draft is not worth losing the screen. */
  }
}

/** Called once the profile is saved: the draft has served its purpose and
    must not linger on a shared machine (PRD rule 3 - the private
    attributes are in here). */
export function clearOnboardingDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch { /* nothing to do */ }
}

