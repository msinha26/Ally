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
import {
  applyOnboardingAnswers, currentUser, establishCity as applyCity,
  resolveLandmark, setAnchorAreaIfUnset, setHomeAreaIfUnset,
} from "@/lib/store";
import * as areas from "@/lib/areas";
import { samePlaceCity } from "@/lib/onboarding";

/** A cap on the summary, for the same reason every text field has one: a
    profile is a page, not a book. */
const MAX_SUMMARY = 4000;

export async function POST(request: NextRequest) {
  await requireUser();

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

  /* PM 2026-12-24, enforced server-side (the browser is not trusted): the
     move-from city must not be the settle-in city - nobody moves from
     Lucknow to settle in Lucknow. The client blocks it and hides the
     option; this refuses to persist a clashing pair anyway. */
  if (samePlaceCity(answers.moved_from, answers.city)) {
    return NextResponse.json(
      { ok: false, error: "moved_from_same_as_city", message: "You can't move from the city you're settling in." },
      { status: 400 },
    );
  }

  /* THE CITY FIRST, THEN ITS AREAS, THEN THE ANSWERS (2026-12-13).
     This used to warm the areas before reading the body at all, which
     fetched for whatever city was already active - the default - and
     settled the person's OWN city halfway through applyOnboardingAnswers,
     against a cache nobody had filled for it. Every name-validated lookup
     after that (their home area, above all) was asking the wrong city's
     list, or an empty one once the default was removed.

     establishCity is async, so unlike the synchronous path inside
     applyOnboardingAnswers it can geocode a city the bundled LGD list
     knows by name but not by position - which is every small city, and
     the reason Mamit never became a registry city at all. */
  if (typeof (answers as Record<string, string>).city === "string") {
    /* WITH THE STATE THEY PICKED BESIDE IT (PM 2026-12-21). The cascade
       asks for the state first and only then the city, and that answer
       was being dropped here - so a city name that exists in two states
       resolved to whichever the baseline listed first. */
    await applyCity(
      (answers as Record<string, string>).city,
      (answers as Record<string, string>).city_state,
    );
  }
  await areas.getAreas();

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

  /* THE ANCHOR (office/college/hospital). applyOnboardingAnswers pins it
     only when a LISTED area name appears inside the typed address - with
     a thin or empty area list that never matches, and the housing corner
     on Home then had no anchor and showed no area distances at all
     (reported 2026-12-15: area added via Add and selected, office address
     given, "within 10 km" answered, still no area info). So geocode the
     address itself and pin the area it lands in. The point is used once
     and dropped; only the area id is kept (R-08). */
  const anchorText = (answers.anchor_address ?? "").trim();
  if (anchorText && !currentUser().anchorAreaId) {
    const resolved = await resolveLandmark(anchorText);
    if (resolved.areaId) setAnchorAreaIfUnset(resolved.areaId);
  }

  /* PM 2026-12-24: the answers, summaries, profile and completion marker
     are queued on the mirror by the store calls above - wait for them to
     land before answering, or a freeze right after the response loses them. */
  const { mirrorIdle } = await import("@/lib/persist");
  await mirrorIdle(8_000);
  /* PM 2026-12-24 URGENT: the completion marker is the ONE write that gates
     navigation - a cold lambda reading profiles.confirmed_at = null bounces a
     FINISHED user back to /onboarding (bookmark tab -> "Anything you dislike"
     for a user who had approved the profile). The mirror queue only waits
     for its attempts, and the mirror swallows errors, so await the marker
     itself, strictly, with retries. */
  const { persistConfirmedAtStrict } = await import("@/lib/persist");
  const { profile } = await import("@/lib/store");
  const confirmedAt = profile().confirmedAt;
  let marked = false;
  let markError: unknown = null;
  for (let attempt = 0; attempt < 3 && !marked; attempt++) {
    try {
      await persistConfirmedAtStrict(currentUser().id, confirmedAt ?? new Date().toISOString());
      marked = true;
    } catch (e) {
      markError = e;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (!marked)
    console.error("[onboarding/complete] confirmed_at strict write failed 3x:",
      markError instanceof Error ? markError.message : markError);
  return NextResponse.json({ ok: true });
}
