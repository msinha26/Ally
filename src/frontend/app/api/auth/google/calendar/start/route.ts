/* The start of the calendar grant — the one that is NEVER part of sign-in
 * (rhythm-and-calendar.md 3.1).
 *
 * Reached only from a signed-in screen: the "Add to Google Calendar" button
 * on a rhythm slot, or "Connect Google Calendar" on /me. The person is
 * already in; this asks Google for the calendar scope alone.
 *
 * The pending slot rides in the state itself (encoded, not a separate
 * cookie), so the callback cannot write to any slot other than the one the
 * person just tapped — and a state that does not verify never reaches a
 * write at all.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import * as store from "@/lib/store";
import { requireUser } from "@/lib/session";
import {
  CALENDAR_BUSY_SCOPE, CALENDAR_STATE_COOKIE, CALENDAR_VERIFIER_COOKIE,
  CALENDAR_FLOW_TTL_S, calendarConfigured, calendarConsentUrl,
  encodeCalendarState, pkcePair,
} from "@/lib/google-calendar";
import { googleOAuthConfig } from "@/lib/google-oauth";

export async function GET(request: Request) {
  if (!calendarConfigured()) {
    /* Not reachable from the screens, which only link here when configured. */
    return NextResponse.redirect(new URL("/rhythm", request.url));
  }

  const { account } = await requireUser();

  /* The slot, if this is a per-slot ask, must be the person's own. */
  let slotId: string | null = null;
  const asked = new URL(request.url).searchParams.get("slot");
  if (asked) {
    const slot = store.rhythm().find((s) => s.id === asked && s.userId === account.userId);
    if (!slot) return NextResponse.redirect(new URL("/rhythm", request.url));
    slotId = slot.id;
  }

  /* ?read=1 asks for the FREEBUSY scope instead of the write one: "let
     Ally see when I'm busy" on the rhythm screen (PM 2026-12-07). A
     separate ask, a separate grant, and never bundled with the write. */
  const wantsRead = new URL(request.url).searchParams.get("read") === "1";
  const kind = wantsRead ? "busy" : "write";

  const config = googleOAuthConfig()!;
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const state = encodeCalendarState(slotId, kind);
  const { verifier, challenge } = pkcePair();

  const jar = await cookies();
  jar.set(CALENDAR_STATE_COOKIE, state, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: CALENDAR_FLOW_TTL_S,
    secure: process.env.NODE_ENV === "production",
  });
  jar.set(CALENDAR_VERIFIER_COOKIE, verifier, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: CALENDAR_FLOW_TTL_S,
    secure: process.env.NODE_ENV === "production",
  });

  return NextResponse.redirect(
    calendarConsentUrl({
      config, origin, state, codeChallenge: challenge,
      ...(wantsRead ? { scope: CALENDAR_BUSY_SCOPE } : {}),
    }),
  );
}
