/* PM 2026-12-23: the daily check-in email goes to the signup email at the
   exact time configured on the settings screen (checkins.preferredTime). */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as store from "../../src/frontend/lib/store.ts";
import { db } from "../../src/frontend/lib/store.ts";
import { ensureCheckinEmails } from "../../src/frontend/lib/mail.ts";

function setup() {
  store.resetStore();
  const email = `checkin-${Date.now()}@example.in`;
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  return email;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** A wall-clock time that is genuinely still ahead ON TODAY'S CLOCK.
 *  An hour from now is not that in the last hour of the day: it wraps to
 *  00:xx, which is this morning. 23:59 always is, except in its own
 *  minute. */
const laterToday = () => {
  const inAnHour = new Date(Date.now() + 60 * 60_000);
  return inAnHour.getDate() === new Date().getDate() ? hhmm(inAnHour) : "23:59";
};

function setCheckin(time: string | null, daily = true, channels: string[] = ["email"]) {
  const me = store.currentUser();
  const ck = db().checkins.find((c) => c.userId === me.id)!;
  ck.dailyEnabled = daily;
  ck.preferredTime = time;
  ck.channels = channels as never;
}

describe("daily check-in email at the configured time", () => {
  beforeEach(() => { setup(); });

  test("sent to the signup email once the configured time has arrived", () => {
    const email = store.currentUser().email!;
    setCheckin(hhmm(new Date(Date.now() - 60_000))); /* 1 minute ago */
    ensureCheckinEmails();
    const mail = db().outbox.filter((m) => m.subject === "Ally check-in");
    assert.equal(mail.length, 1);
    assert.equal(mail[0].to, email);
    assert.match(mail[0].body, /How are you feeling right now\?/);
  });

  test("not sent before the configured time", () => {
    /* FIXED 2026-12-28, and the product was never wrong here.
       This read `hhmm(now + 1h)` as "one hour ahead" - but hhmm is a
       WALL-CLOCK time, so after 23:00 it wraps to 00:xx, which is a time
       earlier TODAY, not later. ensureCheckinEmails compares against today
       at HH:MM and correctly saw it as passed, so the test failed every
       evening after eleven and passed the rest of the day. The first read
       of it (mine) was that the product fired a day early; it does not -
       at 23:40 a 00:30 check-in HAS passed, 23 hours ago, and sending it
       once is right.
       A time that is genuinely later today is what this test needs, so it
       says so explicitly rather than assuming an hour never crosses a
       day. */
    setCheckin(laterToday());
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 0);
  });

  test("a time earlier TODAY counts as due - it is not deferred to tomorrow", () => {
    /* The other side of the same boundary, so neither reading can be
       changed by accident later. */
    /* Midnight today, because it is the ONLY wall-clock time guaranteed to
       be earlier today whatever the hour - "90 minutes ago" is yesterday
       when the suite runs at 00:50, which is the same wrap that made the
       test above fail every evening. */
    setCheckin("00:00");
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 1);
  });

  test("not sent when daily check-ins are off, or email channel is off, or no time set", () => {
    setCheckin(hhmm(new Date(Date.now() - 60_000)), false);
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 0);
    setCheckin(hhmm(new Date(Date.now() - 60_000)), true, ["whatsapp"]);
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 0);
    setCheckin(null);
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 0);
  });

  test("idempotent - once per day", () => {
    setCheckin(hhmm(new Date(Date.now() - 60_000)));
    ensureCheckinEmails();
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 1);
  });
});
