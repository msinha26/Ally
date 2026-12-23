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
    setCheckin(hhmm(new Date(Date.now() + 60 * 60_000))); /* 1 hour ahead */
    ensureCheckinEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Ally check-in").length, 0);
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
