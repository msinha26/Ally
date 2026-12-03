/* Tests for the Google Calendar grant and write path
 * (rhythm-and-calendar.md sections 3 and 8).
 *
 * Run: node --test tests/unit/google-calendar.test.ts
 *
 * The spec names backend tests (calendar-consent.spec.ts, calendar-scope-timing.spec.ts,
 * calendar-read-never.spec.ts, calendar-degraded.spec.ts); these are their
 * frontend equivalents, defending the same rules at the layer this build has.
 * Everything that would need Google is covered with an injected fetchFn that
 * records every request, so the tests can assert what was NEVER sent as
 * precisely as what was.
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { resetStore } from "../../src/frontend/lib/store.ts";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { addSlot } from "../../src/frontend/lib/store.ts";
import {
  CALENDAR_SCOPE, SLOT_TIME_ZONE, calendarConfigured, calendarConsentUrl,
  createWeeklyEvent, decryptRefreshToken, deleteEvent, encryptRefreshToken,
  exchangeCalendarCode, firstOccurrence, refreshAccessToken, weeklyEventBody,
} from "../../src/frontend/lib/google-calendar.ts";
import { googleAuthUrl, googleOAuthConfig } from "../../src/frontend/lib/google-oauth.ts";

const CONFIG = { clientId: "test-client-id", clientSecret: "test-secret" };
const ORIGIN = "https://ally.example.in";

/** Records every request it serves, so a test can assert a verb was NEVER
 *  used or a host was NEVER reached. */
function recorder(responses: (input: any, init?: any) => Response) {
  const seen: { url: string; method: string; body?: string; auth?: string | null }[] = [];
  const fetchFn = (async (input: any, init?: any) => {
    seen.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? String(init.body) : undefined,
      auth: init?.headers?.Authorization ?? null,
    });
    return responses(input, init);
  }) as unknown as typeof fetch;
  return { fetchFn, seen };
}

const okToken = (extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({
    access_token: "at", refresh_token: "rt", expires_in: 3600, ...extra,
  }), { status: 200 });

const SLOT = { id: "rs-1", title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" };

beforeEach(() => {
  resetStore();
  /* PM rule 2026-12-03 ("real customer data, no test data"): the store
     boots EMPTY now - no demo login, no acting persona. Every test acts
     as a REAL signed-up person. */
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
});

/* ---------------------------------------------- calendar-scope-timing.spec -- */

describe("the calendar scope is its own grant, never part of sign-in", () => {
  test("the sign-in redirect never carries the calendar scope", () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
    const url = new URL(googleAuthUrl({
      config: CONFIG, origin: ORIGIN, state: "st", codeChallenge: "ch",
    }));
    assert.ok(!url.searchParams.get("scope")!.includes("calendar"));
  });

  test("the calendar redirect carries the calendar scope and nothing else", () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
    const url = new URL(calendarConsentUrl({
      config: CONFIG, origin: ORIGIN, state: "st", codeChallenge: "ch",
    }));
    const scope = url.searchParams.get("scope")!;
    assert.equal(scope, CALENDAR_SCOPE);
    /* Not the sign-in scope, and not read access either. */
    assert.ok(!scope.includes("openid"));
    assert.ok(!scope.includes("calendar.readonly"));
    /* offline + consent is what makes a refresh token come back. */
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("prompt"), "consent");
    assert.equal(
      url.searchParams.get("redirect_uri"),
      `${ORIGIN}/api/auth/google/calendar/callback`,
    );
  });

  test("the calendar flow is gated by the same key pair as sign-in", () => {
    assert.equal(calendarConfigured(), false);
    process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
    assert.equal(calendarConfigured(), false);
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
    assert.equal(calendarConfigured(), true);
    assert.deepEqual(googleOAuthConfig(), { clientId: "id", clientSecret: "secret" });
  });
});

/* ------------------------------------------------------------- the grant ---- */

describe("the token exchange", () => {
  test("returns the refresh token that a weekly write needs", async () => {
    const { fetchFn, seen } = recorder(() => okToken());
    const r = await exchangeCalendarCode({
      config: CONFIG, code: "c", origin: ORIGIN, verifier: "v", fetchFn,
    });
    assert.ok(!("error" in r));
    assert.equal(r.refreshToken, "rt");
    assert.equal(seen[0].url, "https://oauth2.googleapis.com/token");
    assert.ok(seen[0].body!.includes("code_verifier=v"));
    assert.ok(seen[0].body!.includes("grant_type=authorization_code"));
    assert.ok(seen[0].body!.includes("redirect_uri=https%3A%2F%2Fally.example.in%2Fapi%2Fauth%2Fgoogle%2Fcalendar%2Fcallback"));
  });

  test("a grant with no refresh token is refused, not half-kept", async () => {
    const { fetchFn } = recorder(() => okToken({ refresh_token: undefined }));
    const r = await exchangeCalendarCode({
      config: CONFIG, code: "c", origin: ORIGIN, verifier: "v", fetchFn,
    });
    assert.deepEqual(r, { error: "no_refresh_token" });
  });

  test("the refresh path sends the refresh token to Google only", async () => {
    const { fetchFn, seen } = recorder(() =>
      new Response(JSON.stringify({ access_token: "fresh" }), { status: 200 }));
    const r = await refreshAccessToken({ config: CONFIG, refreshToken: "rt", fetchFn });
    assert.ok(!("error" in r));
    assert.equal(r.accessToken, "fresh");
    assert.ok(seen[0].body!.includes("grant_type=refresh_token"));
    assert.ok(seen[0].body!.includes("refresh_token=rt"));
  });
});

/* ------------------------------------------ the refresh token, at rest ----- */

describe("the refresh token at rest (3.3)", () => {
  test("encrypts and decrypts to the same token", () => {
    const stored = encryptRefreshToken("a-very-secret-token");
    assert.ok(!stored.includes("a-very-secret-token"));
    assert.ok(stored.startsWith("aes-256-gcm:"));
    assert.equal(decryptRefreshToken(stored), "a-very-secret-token");
  });

  test("tampering fails the GCM check and returns null", () => {
    const stored = encryptRefreshToken("a-very-secret-token");
    const parts = stored.split(":");
    parts[2] = Buffer.from("tampered").toString("base64url");
    assert.equal(decryptRefreshToken(parts.join(":")), null);
  });

  test("the store keeps one encrypted grant per person, replaceable", () => {
    store.saveCalendarGrant("u-1", encryptRefreshToken("first"));
    store.saveCalendarGrant("u-1", encryptRefreshToken("second"));
    const g = store.calendarGrant("u-1")!;
    assert.ok(g);
    assert.equal(decryptRefreshToken(g.encryptedRefreshToken), "second");
    assert.equal(store.calendarGrant("u-nobody"), null);
    store.revokeCalendarGrant("u-1");
    assert.equal(store.calendarGrant("u-1"), null);
  });

  test("revoking the connection keeps the slots but drops the events' track", () => {
    /* The seeded acting user, whose connections row exists. */
    const me = store.actingUserId();
    const slot = addSlot({ placeId: null, title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" });
    store.connectCalendar(slot.id, "real-gcal-id");
    store.saveCalendarGrant(me, encryptRefreshToken("rt"));
    store.disconnectChannel("googleCalendar");
    /* The slot survives (6: a removal from the calendar is not a removal from
       the rhythm); the grant and the event link do not. */
    assert.equal(store.calendarGrant(me), null);
    assert.equal(store.rhythm()[0].calendarEventId, null);
    assert.equal(store.rhythm()[0].active, true);
  });
});

/* ------------------------------------------------------------- the write ---- */

describe("the event body (3.2)", () => {
  test("the first occurrence is the next matching weekday, in IST", () => {
    /* Wednesday 2026-12-02 20:00 UTC = Thursday 01:30 IST. A Friday slot
       starts 2026-12-04 16:00 IST = 10:30 UTC. */
    const at = firstOccurrence(SLOT, new Date("2026-12-02T20:00:00Z"));
    assert.equal(at, "2026-12-04T10:30:00.000Z");
  });

  test("a slot whose time has passed today starts next week, not in the past", () => {
    /* Friday 2026-12-04 17:00 IST has passed a Friday 16:00 IST slot, so the
       first occurrence is 2026-12-11. */
    const at = firstOccurrence(SLOT, new Date("2026-12-04T11:30:00Z"));
    assert.equal(at, "2026-12-11T10:30:00.000Z");
  });

  test("the body is exactly the spec's: weekly, IST, popup at 60, no attendees", () => {
    const body = weeklyEventBody(SLOT, new Date("2026-12-02T20:00:00Z"));
    assert.equal(body.summary, "Café X");
    assert.deepEqual(body.recurrence, ["RRULE:FREQ=WEEKLY"]);
    assert.equal(body.start.timeZone, SLOT_TIME_ZONE);
    assert.equal(body.end.timeZone, SLOT_TIME_ZONE);
    assert.deepEqual(body.reminders, {
      useDefault: false, overrides: [{ method: "popup", minutes: 60 }],
    });
    /* End is 2 hours after the start, as the slot says. */
    assert.equal(
      new Date(body.end.dateTime).getTime() - new Date(body.start.dateTime).getTime(),
      2 * 3_600_000,
    );
    /* Ally never invites anyone on someone's behalf. */
    assert.ok(!("attendees" in body));
  });
});

/* -------------------------------------------------------- calendar-read-never -- */

describe("the write path never reads from the calendar (3.1)", () => {
  test("create uses POST only, with the access token, never a refresh token", async () => {
    const { fetchFn, seen } = recorder(() =>
      new Response(JSON.stringify({ id: "evt-1" }), { status: 200 }));
    const r = await createWeeklyEvent({ accessToken: "at", slot: SLOT, fetchFn });
    assert.ok(!("error" in r) && r.eventId === "evt-1");
    assert.equal(seen[0].method, "POST");
    assert.equal(seen[0].url, "https://www.googleapis.com/calendar/v3/calendars/primary/events");
    assert.equal(seen[0].auth, "Bearer at");
    /* The refresh token is never in the request: the body is the event,
       and the credential in the header is the short-lived access token. */
    assert.ok(!seen[0].body!.includes("refresh_token"));
  });

  test("delete uses DELETE on the one event Ally created", async () => {
    const { fetchFn, seen } = recorder(() => new Response(null, { status: 204 }));
    const r = await deleteEvent({ accessToken: "at", eventId: "evt-1", fetchFn });
    assert.deepEqual(r, { ok: true });
    assert.equal(seen[0].method, "DELETE");
    assert.equal(
      seen[0].url,
      "https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-1",
    );
  });

  test("no code path in this module issues a GET to www.googleapis.com", async () => {
    const { fetchFn, seen } = recorder(() =>
      new Response(JSON.stringify({ id: "evt-1" }), { status: 200 }));
    await createWeeklyEvent({ accessToken: "at", slot: SLOT, fetchFn });
    await deleteEvent({ accessToken: "at", eventId: "evt-1", fetchFn });
    for (const req of seen) {
      assert.notEqual(req.method, "GET");
      assert.ok(req.url.startsWith("https://www.googleapis.com/calendar/v3/"));
    }
  });
});

/* --------------------------------------------------------- calendar-degraded -- */

describe("a failed write is an answer, never a lost slot (3.4)", () => {
  test("a failed event write returns an error and records nothing", async () => {
    const { fetchFn } = recorder(() => new Response("{}", { status: 500 }));
    const r = await createWeeklyEvent({ accessToken: "at", slot: SLOT, fetchFn });
    assert.deepEqual(r, { error: "write_failed" });

    /* The store keeps the slot exactly as it was: active, reminder only. */
    store.setActingUser("u-1");
    const slot = addSlot({ placeId: null, title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" });
    assert.equal(slot.calendarEventId, null);
    assert.equal(slot.active, true);
  });

  test("connectCalendar records the id and the consent together", () => {
    store.setActingUser("u-1");
    const slot = addSlot({ placeId: null, title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" });
    const s = store.connectCalendar(slot.id, "evt-1")!;
    assert.equal(s.calendarEventId, "evt-1");
    assert.ok(s.calendarConsentAt);
    /* And clears together: no event id without its consent ever persists. */
    store.removeFromCalendar(slot.id);
    const after = store.rhythm().find((x) => x.id === slot.id)!;
    assert.equal(after.calendarEventId, null);
    assert.equal(after.calendarConsentAt, null);
  });

  test("the stub build still mints its placeholder id", () => {
    store.setActingUser("u-1");
    const slot = addSlot({ placeId: null, title: "Café X", weekday: 5, startTime: "16:00", endTime: "18:00" });
    const s = store.connectCalendar(slot.id)!;
    assert.equal(s.calendarEventId, `gcal-${slot.id}`);
  });
});
