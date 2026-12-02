/* ===========================================================================
   Google Calendar — the separate consent grant and the write path for rhythm
   slots (rhythm-and-calendar.md section 3).

   LIVE   when the sign-in key pair is set (GOOGLE_OAUTH_CLIENT_ID and
          GOOGLE_OAUTH_CLIENT_SECRET, the same pair lib/google-oauth.ts reads):
          the person is signed in, taps "Add to Google Calendar" on a slot or
          "Connect Google Calendar" on /me, and is sent to Google for THIS
          scope alone.
   STUB   when it is not: the buttons keep their in-process behaviour and
          nothing leaves the machine. The key pair is the whole difference.

   THREE RULES THIS FILE EXISTS TO KEEP (all from rhythm-and-calendar.md):

   1. The calendar scope is requested HERE, never at sign-in (section 3.1).
      lib/google-oauth.ts has no way to reach it, and the tests assert the
      sign-in URL never carries it. Requesting calendar access to sign up is
      exactly the pattern PRD 8.7 is drawn against.

   2. Ally READS NOTHING from the calendar (section 3.1, PRD 10.3). The only
      verbs below are POST (the event) and DELETE (an event Ally itself
      created). There is no GET against www.googleapis.com anywhere in this
      module, and a review would reject one.

   3. One event per slot, after a yes (section 3.2). The body is exactly the
      spec's: weekly RRULE, Asia/Kolkata, a popup reminder an hour before,
      and NO attendees — Ally never invites anyone on someone's behalf.

   Tokens (section 3.3): the grant asks for access_type=offline, so Google
   returns a refresh token. It is stored encrypted (AES-256-GCM under
   GOOGLE_TOKEN_ENCRYPTION_KEY) in the in-process store, keyed to the user —
   never in a cookie, never in the browser. Revoking the connection on /me
   deletes the token and leaves existing events in place: they are the
   person's events now.

   DEGRADED (section 3.4): every write here can fail. When one does, the
   caller keeps the slot and the reminders working; the calendar is an
   optional convenience, which is why PRD 5.3 rates it P0 but "optional".

   This module is deliberately free of next/headers, so it can be tested
   under plain node (tests/unit/google-calendar.test.ts). The request-bound
   half — the pending-slot cookie and the redirects — lives in the two
   calendar route handlers.
   =========================================================================== */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import {
  type GoogleOAuthConfig, googleOAuthConfig, pkcePair, randomState,
} from "./google-oauth.ts";

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const CALENDAR_STATE_COOKIE = "ally_gcal_state";
export const CALENDAR_VERIFIER_COOKIE = "ally_gcal_verifier";
/** The pending slot rides in the state itself, so no extra cookie is needed
 *  and a stale flow can never write to a slot the person did not just tap. */
export const CALENDAR_FLOW_TTL_S = 600;

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const EVENTS_ENDPOINT = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
/** IST by spec (section 3.2). Ally launches in Bengaluru; the timezone is a
 *  constant here, not a per-user preference to invent. */
export const SLOT_TIME_ZONE = "Asia/Kolkata";

export function calendarConfigured(): boolean {
  return googleOAuthConfig() !== null;
}

export function calendarCallbackUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/auth/google/calendar/callback`;
}

/* --------------------------------------------------------------- the grant -- */

/** The consent URL for the calendar scope and nothing else. `offline` +
 *  `prompt=consent` is what makes Google return a refresh token even for a
 *  person who granted this scope before: without it a re-grant silently
 *  reuses the old consent screen and returns no token to keep. */
export function calendarConsentUrl(args: {
  config: GoogleOAuthConfig;
  origin: string;
  state: string;
  codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: args.config.clientId,
    redirect_uri: calendarCallbackUrl(args.origin),
    response_type: "code",
    scope: CALENDAR_SCOPE,
    state: args.state,
    code_challenge: args.codeChallenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

export { pkcePair, randomState };

/* ------------------------------------------------------- the pending slot -- */

/**
 * The pending slot rides in the state itself, so the callback cannot write to
 * any slot other than the one the person just tapped — and a state that does
 * not verify never reaches a write at all. `state` is what Google echoes
 * back, so the slot id is bound to the random half by position, and the
 * callback checks BOTH halves before anything is written.
 */
export function encodeCalendarState(slotId: string | null): string {
  return `${slotId ?? ""}.${randomState()}`;
}

export function parseCalendarState(state: string): { slotId: string | null } {
  const idx = state.indexOf(".");
  if (idx < 0) return { slotId: null };
  const slotId = state.slice(0, idx);
  return { slotId: slotId || null };
}

/* ------------------------------------------------------- token exchange -- */

export interface CalendarTokens {
  refreshToken: string;
  /** Seconds. Kept so a write can refresh proactively, not reactively. */
  expiresIn: number;
}

export type CalendarTokenError = "exchange_failed" | "no_refresh_token" | "refresh_failed";

export async function exchangeCalendarCode(args: {
  config: GoogleOAuthConfig;
  code: string;
  origin: string;
  verifier: string;
  fetchFn?: typeof fetch;
}): Promise<CalendarTokens | { error: CalendarTokenError }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: args.config.clientId,
        client_secret: args.config.clientSecret,
        code: args.code,
        grant_type: "authorization_code",
        redirect_uri: calendarCallbackUrl(args.origin),
        code_verifier: args.verifier,
      }).toString(),
    });
    if (!res.ok) return { error: "exchange_failed" };
    const body = (await res.json()) as { refresh_token?: string; expires_in?: number };
    /* No refresh token means the grant cannot outlive the access token. For
       a weekly repeating event that is useless, so it is refused rather than
       half-kept. */
    if (!body.refresh_token) return { error: "no_refresh_token" };
    return { refreshToken: body.refresh_token, expiresIn: body.expires_in ?? 3600 };
  } catch {
    return { error: "exchange_failed" };
  }
}

/** A short-lived access token for the write. Refresh tokens are used for
 *  exactly one thing: minting these. They are never sent to the events
 *  endpoint. */
export async function refreshAccessToken(args: {
  config: GoogleOAuthConfig;
  refreshToken: string;
  fetchFn?: typeof fetch;
}): Promise<{ accessToken: string } | { error: CalendarTokenError }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: args.config.clientId,
        client_secret: args.config.clientSecret,
        refresh_token: args.refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    if (!res.ok) return { error: "refresh_failed" };
    const body = (await res.json()) as { access_token?: string };
    if (!body.access_token) return { error: "refresh_failed" };
    return { accessToken: body.access_token };
  } catch {
    return { error: "refresh_failed" };
  }
}

/* -------------------------------------------------- refresh token at rest -- */

/* Encrypted with GOOGLE_TOKEN_ENCRYPTION_KEY (section 3.3). In this build the
   store is in-process memory, so the key gates the PRODUCTION property, not
   the demo: without it a random in-process key is used, the token still never
   appears in a cookie or a response, and a restart clears it with the store. */
let fallbackKey: Buffer | null = null;
function encryptionKey(): Buffer {
  const fromEnv = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim();
  if (fromEnv) return createHash("sha256").update(fromEnv).digest();
  fallbackKey ??= randomBytes(32);
  return fallbackKey;
}

export function encryptRefreshToken(refreshToken: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(refreshToken, "utf8"), cipher.final()]);
  return [
    "aes-256-gcm", iv.toString("base64url"), enc.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(":");
}

export function decryptRefreshToken(stored: string): string | null {
  const [scheme, iv, enc, tag] = stored.split(":");
  if (scheme !== "aes-256-gcm" || !iv || !enc || !tag) return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(enc, "base64url")), decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- the write -- */

export interface SlotForCalendar {
  id: string;
  title: string;
  /** 0 (Sunday) to 6, the same convention rhythm slots use. */
  weekday: number;
  /** "HH:MM" 24-hour. */
  startTime: string;
  endTime: string;
}

/** The first occurrence strictly after `now`: a repeating event has to start
 *  somewhere, and the person chose a weekday, so the start is the next one
 *  of those that has not already passed. Pure so the tests pin it to a date.
 *
 *  IST is a fixed +05:30 with no DST, so day arithmetic in a shifted UTC is
 *  exact: 00:00 IST is 18:30 UTC the day before, so the IST calendar day of
 *  any instant is the UTC day of the instant shifted forward by 5:30. */
export function firstOccurrence(slot: SlotForCalendar, now: Date): string {
  const IST_MS = 5.5 * 3_600_000;
  const [h, m] = slot.startTime.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    /* Noon UTC of each of the next 8 days is safely inside that day's IST
       calendar day (it is 17:30 IST), so the weekday test is stable. */
    const probe = new Date(now);
    probe.setUTCDate(probe.getUTCDate() + i);
    probe.setUTCHours(12, 0, 0, 0);
    const ist = new Date(probe.getTime() + IST_MS);
    if (ist.getUTCDay() !== slot.weekday) continue;

    const at = new Date(Date.UTC(
      ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), h, m, 0,
    ).valueOf() - IST_MS);
    /* Today's slot, already gone: take next week's, not a start in the past. */
    if (at.getTime() <= now.getTime()) continue;
    return at.toISOString();
  }
  /* Unreachable: one of the next 8 days is the weekday. */
  throw new Error("unreachable");
}

/** The exact body of section 3.2, built rather than string-matched: the
 *  tests assert each property so an edit here that breaks a spec rule fails
 *  a named test. */
export function weeklyEventBody(slot: SlotForCalendar, now: Date): {
  summary: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  recurrence: string[];
  reminders: { useDefault: false; overrides: { method: string; minutes: number }[] };
} {
  const startAt = firstOccurrence(slot, now);
  const [sh, sm] = slot.startTime.split(":").map(Number);
  const [eh, em] = slot.endTime.split(":").map(Number);
  const endAt = new Date(new Date(startAt).getTime() +
    ((eh * 60 + em) - (sh * 60 + sm)) * 60_000).toISOString();
  return {
    summary: slot.title,
    start: { dateTime: startAt, timeZone: SLOT_TIME_ZONE },
    end: { dateTime: endAt, timeZone: SLOT_TIME_ZONE },
    recurrence: ["RRULE:FREQ=WEEKLY"],
    reminders: {
      useDefault: false,
      overrides: [{ method: "popup", minutes: 60 }],
    },
    /* Deliberately absent, and asserted in the tests: attendees. Ally never
       invites anyone on someone's behalf. */
  };
}

export async function createWeeklyEvent(args: {
  accessToken: string;
  slot: SlotForCalendar;
  now?: Date;
  fetchFn?: typeof fetch;
}): Promise<{ eventId: string } | { error: "write_failed" }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(EVENTS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${args.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(weeklyEventBody(args.slot, args.now ?? new Date())),
    });
    if (!res.ok) return { error: "write_failed" };
    const body = (await res.json()) as { id?: string };
    if (!body.id) return { error: "write_failed" };
    return { eventId: body.id };
  } catch {
    return { error: "write_failed" };
  }
}

/** Removing a slot deletes the event (section 3.2). Only an id Ally itself
 *  created is ever passed here; the caller checks the slot's calendarEventId
 *  is a live one, not a stub id. */
export async function deleteEvent(args: {
  accessToken: string;
  eventId: string;
  fetchFn?: typeof fetch;
}): Promise<{ ok: true } | { error: "write_failed" }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(`${EVENTS_ENDPOINT}/${encodeURIComponent(args.eventId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${args.accessToken}` },
    });
    if (!res.ok) return { error: "write_failed" };
    return { ok: true };
  } catch {
    return { error: "write_failed" };
  }
}
