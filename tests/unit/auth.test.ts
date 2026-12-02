/* Tests for sign-up, confirmation and sessions (items 1, 2).
 *
 * Run: node --test tests/unit/auth.test.ts
 *
 * lib/auth.ts is deliberately free of next/headers so it can be tested here
 * under plain node. The request-bound half — the cookie and the redirect —
 * lives in lib/session.ts and is exercised in the browser instead.
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  accountByEmail, authenticate, confirmAccount, createAccount, endSession,
  hashPassword, sessionAccount, startSession, verifyPassword,
} from "../../src/frontend/lib/auth.ts";
import { db, outbox, resetStore } from "../../src/frontend/lib/store.ts";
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
  test("a valid token confirms once; the second click is refused", () => {
    const r = createAccount({ email: "c@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    const first = confirmAccount(r.token);
    assert.ok("account" in first);
    assert.ok(first.account.confirmedAt);
    assert.deepEqual(confirmAccount(r.token), { error: "used" });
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
  test("the seeded demo account is confirmed and can log in", () => {
    assert.ok(accountByEmail("aarav@example.in")?.confirmedAt);
    assert.ok("account" in authenticate("aarav@example.in", DEMO_PASSWORD));
  });
  test("the seeded moderator account can log in too", () => {
    assert.ok("account" in authenticate("moderator@ally.example.in", DEMO_PASSWORD));
  });
});

describe("sessions", () => {
  test("a token resolves to its account until it is ended", () => {
    const a = accountByEmail("aarav@example.in")!;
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
