/* Check-in scheduling and the disabled WhatsApp checkbox.

   PM: the day-30/60/90 check-in email goes out on the first preferred day
   ON OR AFTER the checkpoint (weekend pref → Saturday/Sunday; Wednesday
   pref → next Wednesday). Question emails to LOCALS are not scheduled - they
   go out the moment a question is posted. The WhatsApp channel checkbox
   stays visible but disabled (not connected yet).

   Run: node --test tests/unit/checkin-schedule.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { ensureSatisfactionEmails, scheduledCheckinDate } from "../../src/frontend/lib/mail.ts";

const DAY = 864e5;
const CONTROLS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "me", "Controls.tsx"), "utf8");
const CHATS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats", "page.tsx"), "utf8");
const bare = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function asNewcomer(arrivedDaysAgo: number): void {
  const r = auth.createAccount({ email: `ci-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  store.currentUser().arrivedOn = new Date(Date.now() - arrivedDaysAgo * DAY).toISOString();
}

beforeEach(() => {
  store.resetStore();
});

describe("scheduledCheckinDate: first preferred day on or after the checkpoint", () => {
  test("any/unset → the checkpoint date itself", () => {
    // 2026-12-18 is a Friday; day 30 lands on a Friday
    const d = scheduledCheckinDate("2026-11-18T09:00:00Z", 30, null);
    assert.equal(d.getDay(), 5, "checkpoint day kept as-is");
    assert.equal(scheduledCheckinDate("2026-11-18T09:00:00Z", 30, []).getDay(), 5, "empty selection = any day");
  });

  test("weekend pref: a Friday checkpoint moves to Saturday; a Sunday checkpoint stays", () => {
    // 2026-11-18 + 30 days = 2026-12-18, a Friday → moves to Saturday 2026-12-19
    const d = scheduledCheckinDate("2026-11-18T09:00:00Z", 30, ["weekend"]);
    assert.equal(d.getDay(), 6, "lands on Saturday");
    // 2026-11-20 + 30 days = 2026-12-20, a Sunday → stays
    const sun = scheduledCheckinDate("2026-11-20T09:00:00Z", 30, ["weekend"]);
    assert.equal(sun.getDay(), 0, "a Sunday checkpoint stays Sunday");
  });

  test("weekday pref: a Thursday checkpoint moves to the next Wednesday", () => {
    // 2026-12-17 + 30 days = 2027-01-16, a Saturday → next Wednesday is 2027-01-20
    const d = scheduledCheckinDate("2026-12-17T09:00:00Z", 30, ["3"]);
    assert.equal(d.getDay(), 3, "lands on a Wednesday");
    assert.ok(d.getTime() >= new Date("2026-12-17T09:00:00Z").getTime() + 30 * DAY - 12 * 3600 * 1000, "on or after the checkpoint");
  });
});

describe("ensureSatisfactionEmails waits for the preferred day", () => {
  test("pref any: sent as soon as the checkpoint date arrives", () => {
    asNewcomer(30); // day-30 is today
    ensureSatisfactionEmails();
    assert.equal(store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you")).length, 1);
  });

  test("pref = a weekday that is NOT today: not sent today", () => {
    asNewcomer(30);
    const today = new Date().getDay();
    const other = (today + 1) % 7; // a different weekday
    store.updateCheckins({ preferredDay: [String(other)] });
    ensureSatisfactionEmails();
    assert.equal(store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you")).length, 0,
      "day-30 falls today, but the preferred day is tomorrow's weekday - wait");
  });

  test("pref = today's weekday: sent today", () => {
    asNewcomer(30);
    store.updateCheckins({ preferredDay: [String(new Date().getDay())] });
    ensureSatisfactionEmails();
    assert.equal(store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you")).length, 1);
  });

  test("pref weekend: sent today only if today is a weekend", () => {
    asNewcomer(30);
    store.updateCheckins({ preferredDay: ["0", "6"] }); // "weekend" maps to Sun+Sat
    ensureSatisfactionEmails();
    const today = new Date().getDay();
    const sent = store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you")).length;
    assert.equal(sent, today === 0 || today === 6 ? 1 : 0);
  });

  test("PM 2026-12-27: MULTIPLE preferred days - the first chosen weekday on/after the checkpoint wins", () => {
    asNewcomer(30);
    const today = new Date().getDay();
    const other = (today + 1) % 7;
    const third = (today + 2) % 7;
    store.updateCheckins({ preferredDay: [String(third), String(other)] }); // two days chosen
    ensureSatisfactionEmails();
    const sent = store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you")).length;
    assert.equal(sent, other === today ? 1 : 0,
      "day-30 falls today; the nearest chosen weekday (tomorrow) is not today, so it waits");
    // and scheduledCheckinDate picks the EARLIEST matching day in the coming week
    const arrived = new Date(); arrived.setHours(12, 0, 0, 0);
    const due = scheduledCheckinDate(arrived.toISOString(), 0, [String(other), String(third)]);
    assert.equal(due.getDay(), other, "the first chosen weekday on/after the checkpoint");
  });

  test("the check-in email body asks about recent unmarked rhythm, in plain words", () => {
    asNewcomer(30);
    const y = new Date(); y.setDate(y.getDate() - 1);
    const slot = store.addSlot({ placeId: null, title: "Evening walk", weekday: y.getDay(), startTime: "18:00", endTime: "18:30" });
    store.db().rhythmSlots.find((s) => s.id === slot!.id)!.createdAt = new Date(Date.now() - 8 * DAY).toISOString();
    ensureSatisfactionEmails();
    const mail = store.db().outbox.find((m) => m.subject.startsWith("How is Ally working for you"));
    assert.ok(mail && /Evening walk/.test(mail.body) && /how did it go/i.test(mail.body), "rhythm question clubbed into the check-in");
  });
});

describe("the WhatsApp channel checkbox is kept but disabled", () => {
  test("whatsapp box renders disabled with a note; email and app stay enabled", () => {
    const body = bare(CONTROLS);
    assert.match(body, /disabled=\{v === "whatsapp"\}/, "whatsapp checkbox disabled");
    assert.match(body, /\(not connected yet\)/);
    assert.ok(!/disabled=\{v === "email"\}/.test(body), "email checkbox stays enabled");
    assert.match(body, /name="preferredDay"/, "the preferred check-in day control exists");
    assert.match(body, /name="preferredDay"[\s\S]*?multiple/, "PM 2026-12-27: the day dropdown is multi-select");
  });
});

describe("the chats tab has no back arrow", () => {
  test("chats page renders no back link (it is a tab, same level as Home)", () => {
    const body = bare(CHATS);
    assert.ok(!/className="back"/.test(body), "no back arrow on the chat list");
  });
});
