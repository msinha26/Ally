/* The per-slot "Add to your calendar" download - the half of the calendar
 * feature that works without any Google credentials (PM 2026-12-08,
 * verbatim: "Fix the BUG --> Add to calendar in Rythm MUST add the rythm to
 * calendar.").
 *
 * The file is the exact rhythm-and-calendar.md 3.2 event, built by
 * lib/google-calendar.ts slotIcs: the slot title, the next matching weekday
 * in Asia/Kolkata, RRULE:FREQ=WEEKLY, a reminder 60 minutes before, no
 * attendees. Opening it in any calendar (Google, Apple, Outlook) adds the
 * rhythm as a real recurring event - which is what the button says it does.
 *
 * The route is session-gated like every signed-in route, and the slot must
 * be the signed-in person's own: one person's rhythm slot is never handed to
 * another, even as a file. Nothing is recorded on the slot here - no event
 * id exists until a real Google write creates one, so the screen stays
 * honest about what is and is not in a calendar. */

import { NextResponse } from "next/server";
import { sessionToken } from "@/lib/session";
import { sessionAccount } from "@/lib/auth";
import * as store from "@/lib/store";
import { slotIcs } from "@/lib/google-calendar";

export async function GET(request: Request) {
  /* The gate on every signed-in screen, as a redirect: a route handler
     returns, it does not navigate. */
  const account = sessionAccount(await sessionToken());
  if (!account || !account.confirmedAt) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  store.setActingUser(account.userId);

  const slotId = new URL(request.url).searchParams.get("slot") ?? "";
  const slot = store.rhythm().find((s) => s.id === slotId && s.userId === account.userId);
  if (!slot) return NextResponse.redirect(new URL("/rhythm", request.url));

  const body = slotIcs({
    id: slot.id, title: slot.title, weekday: slot.weekday,
    startTime: slot.startTime, endTime: slot.endTime,
  });

  /* A fixed filename, never the slot title: a header is not a place for
     user-typed text. */
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ally-rhythm.ics"',
      "Cache-Control": "no-store",
    },
  });
}
