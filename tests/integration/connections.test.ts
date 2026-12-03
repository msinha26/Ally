/* Connecting WhatsApp, email and Google Calendar.
 *
 * Run: node --test tests/integration/connections.test.ts
 *
 * The property under test is that each one is its OWN grant: connecting or
 * disconnecting one never silently changes another (PRD 8.7).
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

beforeEach(() => {
  store.resetStore();
  /* PM rule 2026-12-03 ("real customer data, no test data"): the store
     boots EMPTY now - no demo login, no acting persona. Every test acts
     as a REAL signed-up person, the same way the app establishes one. */
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

describe("what is connected at the start", () => {
  test("email is on, because they signed up with it", () => {
    assert.equal(store.connections().email.connected, true);
  });

  test("WhatsApp and the calendar are not", () => {
    assert.equal(store.connections().whatsapp.connected, false);
    assert.equal(store.connections().googleCalendar.connected, false);
  });

  test("so Home has something to prompt for", () => {
    assert.deepEqual(store.missingConnections(), ["whatsapp", "googleCalendar"]);
  });
});

describe("connecting WhatsApp", () => {
  test("a valid number connects it", () => {
    const c = store.connectChannel("whatsapp", "+91 98765 43210");
    assert.equal(c.whatsapp.connected, true);
    assert.ok(c.whatsapp.connectedAt, "the grant is timestamped");
  });

  test("only the last four digits are kept for display", () => {
    const c = store.connectChannel("whatsapp", "+91 98765 43210");
    assert.equal(c.whatsapp.numberHint, "•••• 3210");
    assert.ok(!JSON.stringify(c).includes("9876543210"), "the full number is not in the view object");
  });

  test("a number too short is refused", () => {
    assert.throws(() => store.connectChannel("whatsapp", "12345"), /invalid_number/);
    assert.equal(store.connections().whatsapp.connected, false);
  });

  test("it becomes a check-in channel", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    assert.ok(store.meView().checkins.channels.includes("whatsapp"));
  });

  test("and it does NOT connect anything else", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    assert.equal(store.connections().googleCalendar.connected, false, "no implied calendar grant");
  });
});

describe("connecting email", () => {
  test("a valid address connects it", () => {
    store.disconnectChannel("email");
    const c = store.connectChannel("email", "priya@example.in");
    assert.equal(c.email.connected, true);
    assert.equal(c.email.address, "priya@example.in");
  });

  test("an invalid address is refused", () => {
    store.disconnectChannel("email");
    assert.throws(() => store.connectChannel("email", "not-an-address"), /invalid_email/);
    assert.equal(store.connections().email.connected, false);
  });

  test("an empty value falls back to the account address", () => {
    store.disconnectChannel("email");
    const c = store.connectChannel("email", "");
    assert.equal(c.email.address, store.currentUser().email);
  });
});

describe("connecting Google Calendar", () => {
  test("it connects with no value needed", () => {
    const c = store.connectChannel("googleCalendar");
    assert.equal(c.googleCalendar.connected, true);
  });

  test("it is NOT a check-in channel", () => {
    store.connectChannel("googleCalendar");
    const channels = store.meView().checkins.channels as string[];
    assert.ok(!channels.includes("googleCalendar"));
  });

  test("connecting it does not grant a write: a slot still needs its own yes", () => {
    store.connectChannel("googleCalendar");
    const s = store.addSlot({ placeId: null, title: "Walk", weekday: 0, startTime: "07:00", endTime: "08:00" });
    assert.equal(s.calendarEventId, null, "no event until the person says so, per slot");
    assert.equal(s.calendarConsentAt, null);
  });
});

describe("disconnecting", () => {
  test("turning off WhatsApp leaves email alone", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    store.disconnectChannel("whatsapp");
    assert.equal(store.connections().whatsapp.connected, false);
    assert.equal(store.connections().email.connected, true);
  });

  test("the number hint is forgotten", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    store.disconnectChannel("whatsapp");
    assert.equal(store.connections().whatsapp.numberHint, null);
  });

  test("nobody is ever left unreachable: the in-app channel remains", () => {
    store.disconnectChannel("email");
    assert.deepEqual(store.meView().checkins.channels, ["app"]);
  });

  test("revoking the calendar drops the events but keeps the slots", () => {
    store.connectChannel("googleCalendar");
    const s = store.addSlot({ placeId: null, title: "Walk", weekday: 0, startTime: "07:00", endTime: "08:00" });
    store.connectCalendar(s.id);
    assert.ok(store.rhythm().find((x) => x.id === s.id)!.calendarEventId);

    store.disconnectChannel("googleCalendar");
    const after = store.rhythm().find((x) => x.id === s.id)!;
    assert.equal(after.calendarEventId, null, "the token is gone");
    assert.equal(after.active, true, "the slot is still yours");
  });
});

describe("privacy", () => {
  test("a connected number never reaches another member's view", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    for (const id of ["u-priya", "u-rahul", "u-arjun"]) {
      const p = store.publicPerson(id)!;
      const json = JSON.stringify(p);
      assert.ok(!json.includes("3210"), `no number fragment for ${id}`);
      assert.ok(!("whatsapp" in p) && !("email" in p) && !("connections" in p));
    }
  });

  test("the prompt disappears once everything is connected", () => {
    store.connectChannel("whatsapp", "+91 98765 43210");
    store.connectChannel("googleCalendar");
    assert.deepEqual(store.missingConnections(), []);
  });
});
