/* The satisfaction score on Reports and its day-30/60/90 check-in email.

   The PM's words: "we can also provide a score that your current
   satisfaction score is this ... user will be triggered an email or a
   WhatsApp link, and he can provide his rating, which will be captured
   here ... an email will be triggered ... whatever we have given duration,
   30, 60, whatever. And that satisfaction score is what we will display
   here." The WhatsApp variant is not built; the email flow is.

   Run: node --test tests/unit/satisfaction.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { ensureSatisfactionEmails, SATISFACTION_DAYS } from "../../src/frontend/lib/mail.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

function asNewcomer(arrivedDaysAgo: number | null): void {
  const r = auth.createAccount({ email: `sat-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  arriveDaysAgo(arrivedDaysAgo);
}

function arriveDaysAgo(days: number | null): void {
  store.currentUser().arrivedOn = days === null ? null : new Date(Date.now() - days * DAY_MS).toISOString();
}

/** Only this person's satisfaction check-in emails, not signup confirmations
 *  or another test's user. */
function checkinEmails(): Array<{ subject: string; link: string | null }> {
  const me = store.currentUser().email;
  return store.db().outbox.filter((m) => m.to === me && m.subject.startsWith("How is Ally working for you"));
}

beforeEach(() => {
  store.resetForTests?.();
});

describe("the satisfaction score is the latest rating captured from the email check-ins", () => {
  test("null until the person has rated; then the latest day's score", () => {
    asNewcomer(35);
    assert.equal(store.satisfactionView().score, null);
    store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 30, score: 4 });
    assert.equal(store.satisfactionView().score, 4);
    assert.equal(store.satisfactionView().dayIndex, 30);
    store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 60, score: 5 });
    arriveDaysAgo(65);
    assert.equal(store.satisfactionView().score, 5, "the latest rating wins");
    assert.equal(store.satisfactionView().dayIndex, 60);
    assert.equal(store.satisfactionView().scoreForDay(30), 4, "per-day scores stay readable");
  });

  test("re-rating the same day replaces the score (one answer per day)", () => {
    asNewcomer(35);
    store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 30, score: 2 });
    store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 30, score: 5 });
    assert.equal(store.satisfactionView().scoreForDay(30), 5);
    assert.equal(store.db().surveys.filter((s) => s.userId === store.actingUserId() && s.instrument === "satisfaction").length, 1);
  });
});

describe("the check-in email goes out at day 30, 60 and 90, once per day, until rated", () => {
  test("no email before day 30; one per reached day after", () => {
    asNewcomer(10);
    ensureSatisfactionEmails();
    assert.equal(checkinEmails().length, 0, "nothing before day 30");

    arriveDaysAgo(35);
    ensureSatisfactionEmails();
    const mine = checkinEmails();
    assert.equal(mine.length, 1, "one email at day 30");
    assert.match(mine[0].subject, /day 30/);
    assert.equal(mine[0].link, "/satisfaction?day=30", "the link opens the rating page");

    ensureSatisfactionEmails();
    assert.equal(checkinEmails().length, 1, "not sent twice");

    arriveDaysAgo(95);
    ensureSatisfactionEmails();
    assert.equal(checkinEmails().length, 3, "days 30, 60 and 90 each got one");
    assert.deepEqual(SATISFACTION_DAYS, [30, 60, 90]);
  });

  test("once the day is rated, no further email for that day", () => {
    asNewcomer(95);
    store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 60, score: 3 });
    ensureSatisfactionEmails();
    const subjects = checkinEmails().map((m) => m.subject);
    assert.ok(subjects.some((s) => s.includes("day 30")));
    assert.ok(!subjects.some((s) => s.includes("day 60")), "rated day needs no email");
    assert.ok(subjects.some((s) => s.includes("day 90")));
  });
});
