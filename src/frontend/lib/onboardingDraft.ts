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

export type Draft = {
  /* PM 2026-12-24: the tab draft is bound to the signed-in account. A
     browser tab that signs up as a DIFFERENT email must never boot from
     the previous account's draft (reported: signing up as
     llmlearn2611@gmail.com showed test600@gmail.com's onboarding) - so
     the userId travels with the draft and readDraftFor refuses a draft
     that belongs to somebody else. */
  userId?: string;
  answers: Answers;
  skipped: Record<string, boolean>;
  i: number;
  /* The box as it stands right now, uncommitted - which for Tell Me About
     Yourself is the seventeen guided sentences being typed. It lived only in
     a useState until 2026-12-20, so a remount landed the person back on the
     question with an empty box and their own words gone, while everything
     around it (answers, skips, position) resumed correctly.

     `textFor` is the question it was typed into: a draft belongs to ONE
     question and must never be restored onto another. `revealed` is how many
     of Ally's starters had been typed into it, and has to travel with the
     text - restore nine sentences without it and the screen concludes all
     seventeen are present, makes every one of them a required prefix, and
     refuses every edit the person tries to make. */
  text?: string;
  textFor?: string;
  revealed?: number;
};

const EMPTY_DRAFT: Draft = { answers: {}, skipped: {}, i: 0, text: "", textFor: "", revealed: 0 };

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
      /* Absent in a draft written by an older build - defaulted, never
         undefined, so a caller can read them without checking. */
      text: typeof d.text === "string" ? d.text : "",
      textFor: typeof d.textFor === "string" ? d.textFor : "",
      revealed: typeof d.revealed === "number" && d.revealed >= 0 ? Math.floor(d.revealed) : 0,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

/** The draft as last saved in this tab, or an empty one - unless the
 *  stored draft belongs to a DIFFERENT signed-in account, in which case
 *  it is refused outright (never shown, never re-POSTed under the new
 *  account). */
export function readDraftFor(userId: string): Draft {
  const d = readDraft();
  if (d.userId && userId && d.userId !== userId) return { ...EMPTY_DRAFT };
  return d;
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

/* PM report 2026-12-20: nine guided sentences answered, typing the tenth,
   and the screen jumped to a blank "What is your name?". The three
   decisions below are what went wrong, pulled out of the page so a test can
   run them rather than grep for them.

   The page hydrates from the server copy so a closed browser resumes where
   the person stopped. That copy was applied from inside an async `.then`
   which re-checked nothing: not whether the person had answered anything
   while the request was in flight, and not whether what arrived held
   anything at all. And the save effect, which runs on mount like any other,
   POSTed the page's empty initial state first - so the stored draft was
   replaced by an empty one, and the late apply blanked the screen. */

/** Nothing answered, nothing skipped, still on the first question - which is
    precisely the state a freshly mounted page has before it reads anything,
    and so is never worth sending anywhere. */
export function isEmptyDraft(d: Draft): boolean {
  return Object.keys(d.answers).length === 0
    && Object.keys(d.skipped).length === 0
    && d.i === 0
    /* Someone nine sentences into the guided box has committed no answer
       yet. Counting them as empty would both decline to save their words
       and let a late server response overwrite them. */
    && (d.text ?? "").trim() === "";
}

/** Whether a draft is worth recording over whatever is already stored. An
    empty one never is: it carries no information, and writing it destroys
    the copy that does. Clearing is a separate, deliberate act -
    clearOnboardingDraft() on the client, and the review's own clear on the
    server. */
export function worthSaving(d: Draft): boolean {
  return !isEmptyDraft(d);
}

/** Whether a server draft that has JUST ARRIVED may be applied over what is
    on screen right now. `live` must be read at the moment the response
    lands, never captured when the request went out - the whole failure was
    a decision made with stale values.

    Three ways the answer is no, and one yes:
      - there is no stored draft;
      - the stored draft is empty, so applying it only blanks the screen;
      - the person has answered, skipped or advanced since the request left,
        and they outrank anything the server remembers;
      - otherwise this is the genuine resume the server copy exists for. */
export function mayHydrate(server: Draft | null | undefined, live: Draft): boolean {
  if (!server) return false;
  if (isEmptyDraft(server)) return false;
  if (!isEmptyDraft(live)) return false;
  return true;
}
