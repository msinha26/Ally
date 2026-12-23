/* Tests for sign-up, confirmation and sessions (items 1, 2).
 *
 * Run: node --test tests/unit/auth.test.ts
 *
 * lib/auth.ts is deliberately free of next/headers so it can be tested here
 * under plain node. The request-bound half - the cookie and the redirect -
 * lives in lib/session.ts and is exercised in the browser instead.
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  accountByEmail, authenticate, authenticateGoogle, confirmAccount, createAccount,
  endSession, hashPassword, sessionAccount, startSession, verifyPassword,
} from "../../src/frontend/lib/auth.ts";
import {
  connections, db, meView, outbox, planView, resetStore, setActingUser, settingsAlerts,
} from "../../src/frontend/lib/store.ts";
import { DEMO_PASSWORD } from "../../src/frontend/lib/seed.ts";

const GOOD = "a-long-enough-pw";

beforeEach(() => { resetStore(); });

describe("passwords are hashed, never stored", () => {
  test("a hash round-trips and is not the password", () => {
    const h = hashPassword(GOOD);
    assert.ok(!h.includes(GOOD));
    assert.equal(verifyPassword(GOOD, h), true);
  });
  test("a wrong password fails", () => {
    assert.equal(verifyPassword("wrong-password-x", hashPassword(GOOD)), false);
  });
  test("two accounts with the same password get different hashes", () => {
    assert.notEqual(hashPassword(GOOD), hashPassword(GOOD));
  });
  test("a missing or malformed hash never verifies", () => {
    assert.equal(verifyPassword(GOOD, null), false);
    assert.equal(verifyPassword(GOOD, "plaintext"), false);
  });
});

describe("sign-up (item 1)", () => {
  test("creates an unconfirmed account and sends exactly one email", () => {
    const r = createAccount({ email: "new@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    assert.equal(r.account.confirmedAt, null);
    assert.equal(outbox().filter((m) => m.to === "new@example.in").length, 1);
  });
  test("a Google sign-up also sends a confirmation email", () => {
    const r = createAccount({ email: "g@gmail.com", via: "google" });
    assert.ok("account" in r);
    assert.equal(outbox().filter((m) => m.to === "g@gmail.com").length, 1);
  });
  test("an address that already exists is refused, and creates nothing", () => {
    createAccount({ email: "dup@example.in", password: GOOD, via: "email" });
    const before = db().accounts.length;
    const r = createAccount({ email: "DUP@example.in", password: GOOD, via: "email" });
    assert.deepEqual(r, { error: "taken" });
    assert.equal(db().accounts.length, before);
  });
  test("a short password and a malformed address are refused", () => {
    assert.deepEqual(
      createAccount({ email: "x@y.in", password: "short", via: "email" }),
      { error: "weak_password" },
    );
    assert.deepEqual(
      createAccount({ email: "not-an-email", password: GOOD, via: "email" }),
      { error: "invalid_email" },
    );
  });
  test("sign-up creates a newcomer user in pending_consent", () => {
    const r = createAccount({ email: "n2@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    const u = db().users.find((x) => x.id === r.account.userId);
    assert.equal(u?.status, "pending_consent");
    assert.equal(u?.memberKind, "newcomer");
    assert.equal(u?.staffRole, null);
  });
  test("an account carries no role field for anyone to set (item 24)", () => {
    const r = createAccount({ email: "norole@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    assert.equal("role" in r.account, false);
    assert.equal("staffRole" in r.account, false);
  });
});

describe("confirmation (item 1)", () => {
  test("a valid token confirms once; a second click is idempotent success, not an error", () => {
    const r = createAccount({ email: "c@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    const first = confirmAccount(r.token);
    assert.ok("account" in first);
    assert.ok(first.account.confirmedAt);
    /* Double-click / retried request on a used token whose account is confirmed
       lands the person signed in, not on the expired page. */
    const second = confirmAccount(r.token);
    assert.ok("account" in second, "second click still succeeds");
    assert.ok(second.account.confirmedAt);
  });
  test("an unknown token is invalid and an expired one says so", () => {
    assert.deepEqual(confirmAccount("nope"), { error: "invalid" });
    const r = createAccount({ email: "e@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    const row = db().confirmTokens.find((t) => t.token === r.token)!;
    row.expiresAt = new Date(Date.now() - 1000).toISOString();
    assert.deepEqual(confirmAccount(r.token), { error: "expired" });
  });
});

describe("login (item 2)", () => {
  test("an unconfirmed account cannot log in", () => {
    createAccount({ email: "u@example.in", password: GOOD, via: "email" });
    assert.deepEqual(authenticate("u@example.in", GOOD), { error: "unconfirmed" });
  });
  test("a confirmed account logs in, and a wrong password does not", () => {
    const r = createAccount({ email: "ok@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    confirmAccount(r.token);
    assert.ok("account" in authenticate("OK@example.in", GOOD));
    assert.deepEqual(authenticate("ok@example.in", "wrong-password-x"), { error: "mismatch" });
  });
  test("an unknown address gives the same answer as a wrong password", () => {
    assert.deepEqual(authenticate("ghost@example.in", GOOD), { error: "mismatch" });
  });
  test("a REAL confirmed account can log in (PM rule: no seeded demo logins)", () => {
    /* PM rule 2026-12-03 ("real customer data, no test data"): there is
       no seeded demo account any more. A person exists because they SIGNED
       UP, and the login path is tested on one of those. */
    const r = createAccount({ email: "login@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    assert.ok(confirmAccount(r.token) !== null);
    assert.ok(accountByEmail("login@example.in")?.confirmedAt);
    assert.ok("account" in authenticate("login@example.in", GOOD));
  });
});

describe("sessions", () => {
  test("a token resolves to its account until it is ended", () => {
    const r = createAccount({ email: "sessions@example.in", password: GOOD, via: "email" });
    const a = r.account;
    const tok = startSession(a.id);
    assert.equal(sessionAccount(tok)?.id, a.id);
    endSession(tok);
    assert.equal(sessionAccount(tok), null);
  });
  test("an absent or unknown token resolves to nobody", () => {
    assert.equal(sessionAccount(undefined), null);
    assert.equal(sessionAccount("made-up"), null);
  });
});

describe("a new account is a usable account (review C2)", () => {
  test("sign-up creates the profile, connections and check-in rows the app reads", () => {
    const r = createAccount({ email: "fresh@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    setActingUser(r.account.userId);
    // Every tab calls these. Before this fix they returned undefined and the
    // whole app server-errored for anyone who was not the seeded demo user.
    assert.ok(db().profiles.some((p) => p.userId === r.account.userId));
    assert.ok(db().connections.some((c) => c.userId === r.account.userId));
    assert.ok(db().checkins.some((c) => c.userId === r.account.userId));
    assert.doesNotThrow(() => settingsAlerts());
    assert.doesNotThrow(() => meView());
    assert.doesNotThrow(() => planView());
  });

  test("the email they signed up with is already a connected channel", () => {
    const r = createAccount({ email: "reachable@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    setActingUser(r.account.userId);
    assert.equal(connections().email.connected, true);
    assert.equal(connections().email.address, "reachable@example.in");
  });

  test("a new person starts with an empty plan rather than someone else's", () => {
    const r = createAccount({ email: "ownplan@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    setActingUser(r.account.userId);
    assert.equal(planView().progress.done, 0);
    assert.ok(planView().progress.total > 0);
  });
});

describe("a session does not live forever (review I7)", () => {
  test("a token older than its lifetime stops resolving", () => {
    const r = createAccount({ email: "expire@example.in", password: GOOD, via: "email" });
    const a = r.account;
    const tok = startSession(a.id);
    const row = db().sessions.find((s) => s.token === tok)!;
    row.createdAt = new Date(Date.now() - 31 * 86_400_000).toISOString();
    assert.equal(sessionAccount(tok), null);
  });
});

describe("a Google account can sign in again (review I2)", () => {
  test("it has no password, so it is signed in by its address", () => {
    const r = createAccount({ email: "gsignin@gmail.com", via: "google" });
    assert.ok("account" in r);
    confirmAccount(r.token);
    assert.ok("account" in authenticateGoogle("gsignin@gmail.com"));
  });
  test("an address with no Google account is refused", () => {
    assert.deepEqual(authenticateGoogle("nobody@gmail.com"), { error: "mismatch" });
  });
  test("an email account cannot be taken over through the Google path", () => {
    const r = createAccount({ email: "pw@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    confirmAccount(r.token);
    assert.deepEqual(authenticateGoogle("pw@example.in"), { error: "mismatch" });
  });
});
