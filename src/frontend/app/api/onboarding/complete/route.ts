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
import { applyOnboardingAnswers, setHomeAreaIfUnset } from "@/lib/store";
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
  /* An area the person TYPED, that neither source had (PM 2026-12-08:
     "Kalyanpur ... doesnt get stored"). applyOnboardingAnswers resolves
     home_area by name and silently drops an unknown one, and being
     synchronous it cannot geocode.

     AFTER it, not before: the registry searches the ACTIVE city's bbox,
     and the active city only becomes this person's when their answers
     are applied. Registering first searched the default city and found
     a Kalyanpur that was not theirs - or nothing at all. */
  /* PM rule 2026-12-09, verbatim: "WHAT AREAS ARE YOU PLANNING TO SAY AT
     SHOULD BE A MULTISELECT OPTION ALLOWING USER TO SELECT MAX 5 AREAS":
     the answer can now hold up to five areas, so EVERY unknown typed
     name is registered (the loop's first placed area still wins the
     pin, exactly the single-name rule this used to be). */
  const typedAreas = (answers.home_area ?? "")
    .split(" | ")
    .map((x) => x.trim())
    .filter((x) => x && x !== "Not sure yet");
  for (const typedArea of typedAreas) {
    if (areas.areaByName(typedArea)) continue;
    const placed = await areas.registerTypedArea(typedArea);
    /* Nothing is invented when it cannot be placed: no area, no pin, and
       the person's words stay in their onboarding answers either way. */
    if (placed) setHomeAreaIfUnset(placed.id);
  }

  return NextResponse.json({ ok: true });
}
