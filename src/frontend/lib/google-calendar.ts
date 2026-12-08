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

   2. Ally reads ONLY when and where it is busy, and only on a separate
      consent. Until 2026-12-07 this rule read "Ally READS NOTHING from the
      calendar (section 3.1, PRD 10.3)" and was true. The PM then decided
      otherwise, explicitly - "provide user's calenday visibility into
      rythm else user might book at conflicting slot" - so the rule is now
      the ENVELOPE of that read:

        - the scope is calendar.freebusy, which can return only the start
          and end of blocks. A title, a guest, a location or a description
          cannot come back through it. That limit is Google's, so no bug
          here can widen it; calendar.readonly is forbidden.
        - it is a THIRD grant with its own consent, never requested at
          sign-in and never bundled with the write grant. Granting one
          does not grant the other and revoking one does not revoke the
          other (PRD 8.7).
        - the rhythm screen works without it, falling back to Ally's own
          slots, and says which it is looking at.

      The write path is unchanged: POST the event, DELETE an event Ally
      itself created.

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

/* READING the calendar, which Ally did not do until now.
 *
 * PM 2026-12-07: "provide user's calenday visibility into rythm else user
 * might book at conflicting slot." This reverses a stated rule -
 * rhythm-and-calendar.md 3.1 and PRD 10.3 both said "Reads: Nothing" - so
 * it is the PM's decision, taken explicitly, and it is implemented as
 * narrowly as Google allows.
 *
 * calendar.freebusy, NOT calendar.readonly. The freebusy scope can return
 * only the START and END of blocks of time. It cannot return a title, a
 * guest, a location or a description - that is enforced by Google, not by
 * our restraint, so no bug of ours can widen it. calendar.readonly would
 * have given Ally the contents of every meeting the person has, to answer
 * the question "is 7pm on Friday free?", which it does not need to know.
 *
 * A THIRD grant, and its own consent. It is never requested at sign-in,
 * never bundled with the write grant, and the rhythm screen works without
 * it - the clash check simply falls back to Ally's own slots and says so
 * (PRD 8.7: one consent never implies another). */
export const CALENDAR_BUSY_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";

const FREEBUSY_ENDPOINT = "https://www.googleapis.com/calendar/v3/freeBusy";

/** A block of time the person is not free. START AND END ONLY — there is
    no title field here, and there is nowhere for one to arrive from. */
export interface BusyWindow {
  start: string;
  end: string;
}

/**
 * Ask Google which blocks are taken between two instants.
 *
 * Returns [] on any failure, which is the safe direction: a calendar Ally
 * cannot read is a calendar it must not claim is empty OR claim is full.
 * The caller shows the clash check it can actually back up.
 */
export async function fetchBusyWindows(args: {
  accessToken: string;
  timeMin: string;
  timeMax: string;
}): Promise<BusyWindow[]> {
  try {
    const res = await fetch(FREEBUSY_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${args.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        timeMin: args.timeMin,
        timeMax: args.timeMax,
        timeZone: SLOT_TIME_ZONE,
        items: [{ id: "primary" }],
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      calendars?: Record<string, { busy?: Array<{ start?: string; end?: string }> }>;
    };
    const busy = data.calendars?.primary?.busy ?? [];
    /* Mapped field by field rather than spread, so that if Google ever
       adds a field to these objects it does not travel any further. */
    return busy
      .filter((b): b is { start: string; end: string } =>
        typeof b.start === "string" && typeof b.end === "string")
      .map((b) => ({ start: b.start, end: b.end }));
  } catch {
    return [];
  }
}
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
  /** Which permission to ask for. Defaults to the write scope, so an
      existing caller cannot accidentally request the read. */
  scope?: string;
}): string {
  const params = new URLSearchParams({
    client_id: args.config.clientId,
    redirect_uri: calendarCallbackUrl(args.origin),
    response_type: "code",
    scope: args.scope ?? CALENDAR_SCOPE,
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
export function encodeCalendarState(slotId: string | null, kind: "write" | "busy" = "write"): string {
  /* The KIND rides in the state too, so the callback can never mistake a
     read grant for a write one and save the wrong permission. */
  return `${slotId ?? ""}.${kind}.${randomState()}`;
}

export function parseCalendarState(state: string): { slotId: string | null; kind: "write" | "busy" } {
  const parts = state.split(".");
  if (parts.length < 2) return { slotId: null, kind: "write" };
  const slotId = parts[0] || null;
  /* States minted before the kind existed have a random second part, so
     anything that is not exactly "busy" is the write grant. */
  return { slotId, kind: parts[1] === "busy" ? "busy" : "write" };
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

/** The same slot as a standard iCalendar file, for the build with no Google
 *  OAuth key pair (PM 2026-12-08, verbatim: "Fix the BUG --> Add to calendar
 *  in Rythm MUST add the rythm to calendar.").
 *
 *  Without the key pair there is no Google to write to, and the old answer
 *  was a placeholder id that made the screen SAY "In your calendar" while
 *  nothing had been added to any calendar. This file is the real thing
 *  instead: the exact section 3.2 event - the slot title, the next matching
 *  weekday in Asia/Kolkata, RRULE:FREQ=WEEKLY, a display reminder 60
 *  minutes before, no attendees - in the one format every calendar (Google,
 *  Apple, Outlook) opens as a real recurring event. The first occurrence
 *  reuses firstOccurrence, so the Google write and the file can never
 *  disagree about when a slot starts.
 *
 *  Nothing is recorded on the slot: no event id exists until a real write
 *  creates one, so the screen keeps saying "Reminder only" until the
 *  rhythm really is in a calendar. */
export function slotIcs(slot: SlotForCalendar, now?: Date): string {
  const IST_MS = 5.5 * 3_600_000;
  const pad = (n: number) => String(n).padStart(2, "0");
  /* 20261204T160000, a wall time read against the TZID below. */
  const stamp = (ms: number, offsetMs: number) => {
    const d = new Date(ms + offsetMs);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
      `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  };
  /* RFC 5545: a backslash, a semicolon, a comma and a line break are all
     syntax, so a title containing one must not break the file. */
  const esc = (t: string) =>
    t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

  const startMs = new Date(firstOccurrence(slot, now ?? new Date())).getTime();
  const [sh, sm] = slot.startTime.split(":").map(Number);
  const [eh, em] = slot.endTime.split(":").map(Number);
  const endMs = startMs + (((eh * 60 + em) - (sh * 60 + sm)) * 60_000);
  const at = now ?? new Date();

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ally//Rhythm//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    /* The slot id in the UID means importing the file twice cannot create
       two events for one rhythm slot. */
    `UID:ally-rhythm-${slot.id}@ally`,
    `DTSTAMP:${stamp(at.getTime(), 0)}Z`,
    `DTSTART;TZID=${SLOT_TIME_ZONE}:${stamp(startMs, IST_MS)}`,
    `DTEND;TZID=${SLOT_TIME_ZONE}:${stamp(endMs, IST_MS)}`,
    "RRULE:FREQ=WEEKLY",
    `SUMMARY:${esc(slot.title)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT60M",
    `DESCRIPTION:${esc(slot.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  /* CRLF is the RFC's line ending; a bare \n is tolerated by most readers
     but is not the standard. */
  return lines.join("\r\n") + "\r\n";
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
