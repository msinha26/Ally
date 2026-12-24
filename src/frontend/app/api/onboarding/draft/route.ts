/* GET/POST /api/onboarding/draft — the in-progress onboarding answers, saved
   on the server and tied to the signed-in account.

   The client keeps its draft in sessionStorage (deliberately tab-scoped, so
   the private attributes never outlive a browser on a shared computer),
   but a browser that is closed loses it. A login that lands back on
   /onboarding must resume where the person stopped, not at question 1, so
   every commit also POSTs the draft here and the page hydrates from it when
   the tab's own draft is empty. Cleared when the review is approved. */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";
import { worthSaving } from "@/lib/onboardingDraft";

export async function GET() {
  const { account } = await requireUser();
  let draft = store.onboardingDraftOf(account.userId);
  /* Cold lambda: the in-process draft is empty, so pull THIS account's draft
     from Supabase (keyed by user_id - never another account's). */
  if (draft === null) {
    const { fetchOnboardingDraft } = await import("@/lib/persist");
    const row = await fetchOnboardingDraft(account.userId);
    if (row) {
      store.saveOnboardingDraft(account.userId, row);
      draft = store.onboardingDraftOf(account.userId);
    }
  }
  return NextResponse.json({ ok: true, draft });
}

export async function POST(request: NextRequest) {
  const { account } = await requireUser();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }
  const d = body as {
    answers?: Record<string, string>; skipped?: Record<string, boolean>; i?: number;
    text?: string; textFor?: string; revealed?: number;
  };
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    return NextResponse.json({ ok: false, error: "bad draft" }, { status: 400 });
  }
  const answers: Record<string, string> = {};
  const skipped: Record<string, boolean> = {};
  if (d.answers && typeof d.answers === "object" && !Array.isArray(d.answers)) {
    for (const [k, v] of Object.entries(d.answers)) {
      if (typeof v === "string") answers[k] = v;
    }
  }
  if (d.skipped && typeof d.skipped === "object" && !Array.isArray(d.skipped)) {
    for (const [k, v] of Object.entries(d.skipped)) {
      if (typeof v === "boolean") skipped[k] = v;
    }
  }
  const i = typeof d.i === "number" && Number.isFinite(d.i) && d.i >= 0 ? Math.floor(d.i) : 0;
  /* The box as it stands, so a NEW tab resumes mid-sentence rather than on
     an empty Tell Me About Yourself. Free text from a client, so it is
     bounded here: seventeen sentences and their answers run to a few
     thousand characters, and 20k leaves room without letting a draft grow
     without limit. `textFor` is the question it belongs to - a draft must
     never be restored onto a different one - and `revealed` the number of
     starters typed into it, which has to travel with the text. */
  const text = typeof d.text === "string" ? d.text.slice(0, 20000) : "";
  const textFor = typeof d.textFor === "string" ? d.textFor.slice(0, 120) : "";
  const revealed = typeof d.revealed === "number" && Number.isFinite(d.revealed) && d.revealed >= 0
    ? Math.floor(d.revealed) : 0;
  /* Never overwrite a finished journey's state: once approved, the draft is
     meaningless and the profile is the record. */
  if (store.hasCompletedOnboarding()) {
    return NextResponse.json({ ok: true, draft: null });
  }
  /* An empty draft is never stored over one that holds something. The page
     is not the only thing that can POST here - a stale tab, a reload racing
     its own hydrate - and the cost of accepting one is a person losing an
     hour of answers (PM report 2026-12-20). The client declines to send one
     too; this is the layer that actually guarantees it, because it is the
     one holding the data. Clearing stays explicit, in the review's own
     clear. */
  if (!worthSaving({ answers, skipped, i, text })
      && store.onboardingDraftOf(account.userId) !== null) {
    return NextResponse.json({ ok: true, kept: true });
  }
  store.saveOnboardingDraft(account.userId, { answers, skipped, i, text, textFor, revealed });
  /* PM 2026-12-24: EVERY piece of entered data must be persisted. The save
     above queues the Supabase write on the fire-and-forget mirror; Netlify
     freezes the lambda right after the response, so a queue that has not
     run yet is LOST. Wait for it (bounded) before answering. */
  const { mirrorIdle } = await import("@/lib/persist");
  await mirrorIdle(8_000);
  return NextResponse.json({ ok: true });
}
