/* The other half of the calendar grant: Google sends the person back with a
 * one-time code, and IF everything verifies, one event is written for the
 * slot they tapped — nothing else.
 *
 * Order of operations, all server-side:
 *   1. The session must already exist. Unlike the sign-in callback, this
 *      route never creates one: the calendar grant is for someone already
 *      in (rhythm-and-calendar.md 3.1).
 *   2. The state cookie must match Google's state (CSRF), and the slot id
 *      inside it must belong to the signed-in person.
 *   3. The code is exchanged with the PKCE verifier; Google's refresh token
 *      is stored ENCRYPTED, keyed to the user — never in a cookie.
 *   4. One event is created for the slot, exactly as spec'd (3.2), and only
 *      then are calendarEventId and calendarConsentAt recorded together.
 *
 * DEGRADED (3.4): if any step fails, the person lands back on /rhythm with
 * the slot exactly as it was — still active, reminders intact, marked
 * "Reminder only". The calendar is an optional convenience; a failed write
 * must never cost the slot.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sessionToken } from "@/lib/session";
import { sessionAccount } from "@/lib/auth";
import * as store from "@/lib/store";
import {
  CALENDAR_STATE_COOKIE, CALENDAR_VERIFIER_COOKIE,
  createWeeklyEvent, exchangeCalendarCode, fetchBusyWindows, parseCalendarState,
  refreshAccessToken,
} from "@/lib/google-calendar";
import { googleOAuthConfig } from "@/lib/google-oauth";

export async function GET(request: Request) {
  /* The gate on every signed-in screen, answered with a redirect instead of
     next/navigation's throw: a route handler returns, it does not navigate. */
  const account = sessionAccount(await sessionToken());
  if (!account || !account.confirmedAt) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  store.setActingUser(account.userId);

  const fail = () =>
    NextResponse.redirect(new URL("/rhythm?calendar=failed", request.url));
  const done = () =>
    NextResponse.redirect(new URL("/rhythm?calendar=connected", request.url));

  const config = googleOAuthConfig();
  if (!config) return fail();

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expectedState = jar.get(CALENDAR_STATE_COOKIE)?.value;
  const verifier = jar.get(CALENDAR_VERIFIER_COOKIE)?.value;

  /* Clear the flow cookies whatever happens: they are single-use. */
  jar.delete(CALENDAR_STATE_COOKIE);
  jar.delete(CALENDAR_VERIFIER_COOKIE);

  if (!code || !state || !verifier || state !== expectedState) return fail();

  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || url.origin;

  const { slotId, kind } = parseCalendarState(state);

  /* The READ grant (PM 2026-12-07). No slot is involved and nothing is
     written to the calendar: the token is kept so the rhythm screen can
     ask which blocks are taken, and the first answer is fetched now so
     the screen has something the moment it loads.

     Four weeks ahead is the whole window: a weekly slot repeats, so a
     month of blocks is enough to see a clash, and asking for more would
     be collecting what is not needed. */
  if (kind === "busy") {
    const tokens = await exchangeCalendarCode({ config, code, origin, verifier });
    if ("error" in tokens) return fail();
    store.saveCalendarGrant(account.userId, tokens.refreshToken, "busy");

    const access = await refreshAccessToken({ config, refreshToken: tokens.refreshToken });
    if (!("error" in access)) {
      const now = new Date();
      const until = new Date(now.getTime() + 28 * 24 * 60 * 60 * 1000);
      const windows = await fetchBusyWindows({
        accessToken: access.accessToken,
        timeMin: now.toISOString(),
        timeMax: until.toISOString(),
      });
      store.saveBusyBlocks(account.userId, windows);
    }
    /* No connectChannel: that flag is the WRITE connection, and this is
       not it. Granting one must never read as granting the other. */
    return done();
  }

  /* No slot: this was the /me connect, and the grant alone was the point.
     The connection is recorded and the event write is left to a slot tap. */
  if (!slotId) {
    const tokens = await exchangeCalendarCode({ config, code, origin, verifier });
    if ("error" in tokens) return fail();
    store.saveCalendarGrant(account.userId, tokens.refreshToken);
    store.connectChannel("googleCalendar");
    return done();
  }

  /* A slot ask. The slot must be the signed-in person's own — the state was
     minted that way, and this re-checks it rather than trusting the cookie. */
  const slot = store.rhythm().find((s) => s.id === slotId && s.userId === account.userId);
  if (!slot) return fail();

  const tokens = await exchangeCalendarCode({ config, code, origin, verifier });
  if ("error" in tokens) return fail();

  /* The connection is recorded before the write: the person granted the
     scope on Google's own screen, and that grant is real whether or not the
     event write succeeds (3.4). */
  store.saveCalendarGrant(account.userId, tokens.refreshToken);
  store.connectChannel("googleCalendar");

  const access = await refreshAccessToken({ config, refreshToken: tokens.refreshToken });
  if ("error" in access) return fail();

  const event = await createWeeklyEvent({
    accessToken: access.accessToken,
    slot: {
      id: slot.id, title: slot.title, weekday: slot.weekday,
      startTime: slot.startTime, endTime: slot.endTime,
    },
  });
  if ("error" in event) return fail();

  store.connectCalendar(slot.id, event.eventId);
  return done();
}
