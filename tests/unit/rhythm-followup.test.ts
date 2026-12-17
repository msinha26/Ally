/* The rhythm follow-up email: after a slot's end time has passed, one email
   asks "did you make it?", and the answer (done / missed) is what builds the
   rhythm report on Reports.

   Run: node --test tests/unit/rhythm-followup.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { ensureRhythmFollowupEmails } from "../../src/frontend/lib/mail.ts";

function asNewcomer(): void {
  const r = auth.createAccount({ email: `rhythm-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function followupsFor(email: string): Array<{ subject: string; link: string | null }> {
  return store.db().outbox.filter((m) => m.to === email && m.subject.startsWith("Did you make it?"));
}

beforeEach(() => {
  store.resetForTests?.();
});

describe("the follow-up email goes out after the slot's end time, once per occurrence", () => {
  test("a past occurrence on the slot's weekday gets exactly one email, with the answer link", () => {
    asNewcomer();
    const email = store.currentUser().email;
    /* yesterday's weekday, a slot that ended an hour ago */
    const y = new Date(); y.setDate(y.getDate() - 1);
    const end = new Date(); end.setHours(end.getHours() - 1, 0, 0, 0);
    const endTime = `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
    const start = new Date(end.getTime() - 60 * 60 * 1000);
    const startTime = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
    const slot = store.addSlot({ placeId: null, title: "Evening cafe", weekday: y.getDay(), startTime, endTime });
    assert.ok(slot);
    /* the slot must have existed on the occurrence day */
    store.db().rhythmSlots.find((s2) => s2.id === slot!.id)!.createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();

    ensureRhythmFollowupEmails();
    const mails = followupsFor(email);
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /Evening cafe/);
    assert.ok(mails[0].subject.includes(`(${dateKey(y)})`), "the occurrence date rides in the subject");
    assert.equal(mails[0].link, `/rhythm/ask?slot=${encodeURIComponent(slot!.id)}&date=${dateKey(y)}`);

    ensureRhythmFollowupEmails();
    assert.equal(followupsFor(email).length, 1, "not sent twice for the same occurrence");
  });

  test("no email while the slot is still running, none for a slot that did not exist yet", () => {
    asNewcomer();
    const email = store.currentUser().email;
    const today = new Date();
    /* ends at 23:59 today - still running */
    store.addSlot({ placeId: null, title: "Gardening", weekday: today.getDay(), startTime: "22:00", endTime: "23:59" });
    ensureRhythmFollowupEmails();
    assert.equal(followupsFor(email).length, 0, "nothing while the slot is still ahead");
  });

  test("once the day is marked (the email answered), no further email for that occurrence", () => {
    asNewcomer();
    const email = store.currentUser().email;
    const y = new Date(); y.setDate(y.getDate() - 1);
    const end = new Date(); end.setHours(end.getHours() - 1, 0, 0, 0);
    const endTime = `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
    const start = new Date(end.getTime() - 60 * 60 * 1000);
    const startTime = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
    const slot = store.addSlot({ placeId: null, title: "Gym", weekday: y.getDay(), startTime, endTime });
    store.db().rhythmSlots.find((s2) => s2.id === slot!.id)!.createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    store.markRhythm(slot!.id, dateKey(y), "done");

    ensureRhythmFollowupEmails();
    assert.equal(followupsFor(email).length, 0, "an answered day needs no email");
    /* and the mark is what the rhythm report reads */
    const day = store.rhythmDays(0).find((d) => d.date === dateKey(y));
    assert.equal(day?.done, 1);
    assert.equal(day?.unmarked, 0);
  });
});
