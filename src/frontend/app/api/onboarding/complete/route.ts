/* POST /api/onboarding/complete — the review screen's "Looks right".

   Until this fires, NOTHING from onboarding is kept: the answers ride the
   URL to the review screen and die there if the person walks away. Saying
   "Looks right" is the confirmation (R-04), so this is the one moment the
   answers become the Profile — the fields the Profile tab shows back, and
   the edited private summary as the person last fixed it.

   A POST (never a link), so it cannot fire on prefetch, and it is
   session-gated: the answers land on the signed-in person's own profile
   and nobody else's. */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/session";
import { applyOnboardingAnswers } from "@/lib/store";
import * as areas from "@/lib/areas";

/** A cap on the summary, for the same reason every text field has one: a
    profile is a page, not a book. */
const MAX_SUMMARY = 4000;

export async function POST(request: NextRequest) {
  await requireUser();
  /* The answers name areas; the city's own list is fetched at run time,
     so a name the chips never had can still become a pin. */
  await areas.getAreas();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }
  const answers = (body as { answers?: Record<string, string> })?.answers;
  const summary = (body as { summaryPrivate?: string })?.summaryPrivate ?? "";
  /* The public half, which the review screen shows and lets the person
     edit, and which used to be dropped here (PM 2026-12-07). */
  const summaryPublic = (body as { summaryPublic?: string })?.summaryPublic;
  if (!answers || typeof answers !== "object" || Array.isArray(answers))
    return NextResponse.json({ ok: false, error: "no answers" }, { status: 400 });

  applyOnboardingAnswers(
    answers,
    summary.slice(0, MAX_SUMMARY),
    typeof summaryPublic === "string" ? summaryPublic.slice(0, MAX_SUMMARY) : undefined,
  );
  return NextResponse.json({ ok: true });
}
