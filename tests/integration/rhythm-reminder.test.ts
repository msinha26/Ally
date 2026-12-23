/* PM 2026-12-23: a rhythm reminder email goes out 30 minutes before the
   slot's start time - subject "Your Rhythm", body naming the rhythm and
   "About to Start at <time>". */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as store from "../../src/frontend/lib/store.ts";
import { db } from "../../src/frontend/lib/store.ts";
import { ensureRhythmReminderEmails, RHYTHM_REMINDER_MINUTES } from "../../src/frontend/lib/mail.ts";

function setup() {
  const email = `rhythm-${Date.now()}@example.in`;
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  return email;
}

const at = (minsFromNow: number) => {
  const d = new Date(Date.now() + minsFromNow * 60_000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

describe("rhythm start reminder email (30 minutes before)", () => {
  beforeEach(() => { store.resetStore(); setup(); });

  test("a slot starting within the 30-minute window gets the reminder", () => {
    const start = at(RHYTHM_REMINDER_MINUTES - 10); /* starts in 20 min */
    store.addSlot({ placeId: null, title: "Evening walk", weekday: new Date().getDay(), startTime: start, endTime: at(RHYTHM_REMINDER_MINUTES + 40) });
    ensureRhythmReminderEmails();
    const mail = db().outbox.filter((m) => m.subject === "Your Rhythm");
    assert.equal(mail.length, 1);
    assert.match(mail[0].body, /"Evening walk" About to Start at /);
    assert.match(mail[0].body, new RegExp(`About to Start at ${start.replace(":", "\\:")}`));
    assert.match(mail[0].body, /30 minutes before/);
    assert.equal(mail[0].link, "/rhythm");
  });

  test("a slot starting later than 30 minutes away gets nothing yet", () => {
    store.addSlot({ placeId: null, title: "Piano practice", weekday: new Date().getDay(), startTime: at(120), endTime: at(150) });
    ensureRhythmReminderEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Your Rhythm").length, 0);
  });

  test("a slot on another weekday gets nothing today", () => {
    store.addSlot({ placeId: null, title: "Yoga", weekday: (new Date().getDay() + 1) % 7, startTime: at(20), endTime: at(50) });
    ensureRhythmReminderEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Your Rhythm").length, 0);
  });

  test("the reminder is idempotent - one email per slot per day", () => {
    store.addSlot({ placeId: null, title: "Evening walk", weekday: new Date().getDay(), startTime: at(20), endTime: at(50) });
    ensureRhythmReminderEmails();
    ensureRhythmReminderEmails();
    assert.equal(db().outbox.filter((m) => m.subject === "Your Rhythm").length, 1);
  });
});
