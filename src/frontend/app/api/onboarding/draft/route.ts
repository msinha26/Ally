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

export async function GET() {
  const { account } = await requireUser();
  const draft = store.onboardingDraftOf(account.userId);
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
  const d = body as { answers?: Record<string, string>; skipped?: Record<string, boolean>; i?: number };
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
  /* Never overwrite a finished journey's state: once approved, the draft is
     meaningless and the profile is the record. */
  if (store.hasCompletedOnboarding()) {
    return NextResponse.json({ ok: true, draft: null });
  }
  store.saveOnboardingDraft(account.userId, { answers, skipped, i });
  return NextResponse.json({ ok: true });
}
