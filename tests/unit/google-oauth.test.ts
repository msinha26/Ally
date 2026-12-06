/* Tests for the real Google sign-in flow (auth-consent-and-authorization.md 1.1).
 *
 * Run: node --test tests/unit/google-oauth.test.ts
 *
 * lib/google-oauth.ts is deliberately free of next/headers so it can be
 * tested here under plain node. The two things that cannot be tested without
 * Google — the consent screen and the live token exchange — are covered by
 * injected fetchFn responses and by the linking policy test in auth.test.ts
 * territory (confirmViaGoogle, below).
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  createHash,
} from "node:crypto";
import { resetStore } from "../../src/frontend/lib/store.ts";
import {
  accountByEmail as acct, confirmViaGoogle as confirmGoogle, createAccount,
} from "../../src/frontend/lib/auth.ts";
import {
  exchangeCode, googleAuthUrl, googleOAuthConfig, googleOAuthConfigured,
  pkcePair, verifyIdToken,
} from "../../src/frontend/lib/google-oauth.ts";

const CONFIG = { clientId: "test-client-id", clientSecret: "test-secret" };
const ORIGIN = "https://ally.example.in";

beforeEach(() => {
  resetStore();
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
});

describe("the key pair gates the live flow", () => {
  test("no keys, no live flow", () => {
    assert.equal(googleOAuthConfigured(), false);
    assert.equal(googleOAuthConfig(), null);
  });
  test("both keys present, live flow", () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
    assert.deepEqual(googleOAuthConfig(), { clientId: "id", clientSecret: "secret" });
  });
  test("only one key is not enough", () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
    assert.equal(googleOAuthConfig(), null);
  });
});

describe("PKCE (RFC 7636)", () => {
  test("the challenge is the S256 hash of the verifier", () => {
    const { verifier, challenge } = pkcePair();
    assert.equal(
      challenge,
      createHash("sha256").update(verifier).digest("base64url"),
    );
  });
  test("each pair is unique", () => {
    assert.notDeepEqual(pkcePair(), pkcePair());
  });
});

describe("the redirect to Google", () => {
  test("carries the fixed scope, S256, and select_account", () => {
    const url = new URL(googleAuthUrl({
      config: CONFIG, origin: ORIGIN, state: "st", codeChallenge: "ch",
    }));
    assert.equal(url.origin, "https://accounts.google.com");
    const q = url.searchParams;
    assert.equal(q.get("client_id"), CONFIG.clientId);
    assert.equal(q.get("redirect_uri"), `${ORIGIN}/api/auth/google/callback`);
    assert.equal(q.get("response_type"), "code");
    assert.equal(q.get("scope"), "openid email profile");
    assert.equal(q.get("state"), "st");
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.equal(q.get("prompt"), "select_account");
    /* The Calendar scope is a separate, later grant — never requested here. */
    assert.ok(!q.get("scope")!.includes("calendar"));
  });
});

describe("the code exchange", () => {
  test("sends the verifier and both credentials, server-side only", async () => {
    let seen: Request | null = null;
    let sentBody = "";
    const fetchFn = (async (input: any, init: any) => {
      sentBody = String(init.body);
      seen = new Request(input, { method: init.method, headers: init.headers });
      return new Response(JSON.stringify({ id_token: "tok" }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await exchangeCode({
      config: CONFIG, code: "c", origin: ORIGIN, verifier: "v", fetchFn,
    });
    assert.ok(!("error" in r) && r.idToken === "tok");
    assert.equal(seen!.url, "https://oauth2.googleapis.com/token");
    const body = sentBody;
    assert.ok(body.includes("code_verifier=v"));
    assert.ok(body.includes("client_secret=test-secret"));
  });
  test("a failed exchange is an error, never a guess", async () => {
    const fetchFn = (async () =>
      new Response("{}", { status: 400 })) as unknown as typeof fetch;
    const r = await exchangeCode({
      config: CONFIG, code: "c", origin: ORIGIN, verifier: "v", fetchFn,
    });
    assert.deepEqual(r, { error: "exchange_failed" });
  });
});

describe("the id_token check", () => {
  const token = (over: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({
      aud: CONFIG.clientId, iss: "accounts.google.com",
      email: "someone@gmail.com", email_verified: "true",
      ...over,
    }), { status: 200 });
  const fetchOk = (async (_u: any, over: any = {}) => token(over)) as any;

  test("accepts a verified token and returns the identity", async () => {
    const r = await verifyIdToken({
      idToken: "t", clientId: CONFIG.clientId, fetchFn: fetchOk,
    });
    assert.deepEqual(r, {
      email: "someone@gmail.com", name: null, picture: null,
    });
  });
  /* The live defect of 2026-12-06: the URL was built from `args.id_token`,
     a field this function does not take, so every real call asked Google
     about `id_token=undefined` and came back bad_token. The stub above
     ignores the URL (`_u`), so the whole describe block stayed green while
     Google sign-in was broken for everyone. This test reads the URL. */
  test("asks Google about the token it was given, not undefined", async () => {
    let asked = "";
    await verifyIdToken({
      idToken: "the-real-token", clientId: CONFIG.clientId,
      fetchFn: (async (u: any) => { asked = String(u); return token(); }) as any,
    });
    assert.match(asked, /[?&]id_token=the-real-token(&|$)/);
    assert.doesNotMatch(asked, /undefined/);
  });
  test("refuses a token minted for another client", async () => {
    const r = await verifyIdToken({
      idToken: "t", clientId: CONFIG.clientId,
      fetchFn: (async () => token({ aud: "someone-else" })) as any,
    });
    assert.deepEqual(r, { error: "bad_token" });
  });
  test("refuses a look-alike issuer", async () => {
    const r = await verifyIdToken({
      idToken: "t", clientId: CONFIG.clientId,
      fetchFn: (async () => token({ iss: "accounts.g00gle.com" })) as any,
    });
    assert.deepEqual(r, { error: "bad_token" });
  });
  test("refuses an unverified email: not a proof of ownership", async () => {
    const r = await verifyIdToken({
      idToken: "t", clientId: CONFIG.clientId,
      fetchFn: (async () => token({ email_verified: "false" })) as any,
    });
    assert.deepEqual(r, { error: "unverified_email" });
  });
});

describe("the account policy (item 1)", () => {
  test("confirmViaGoogle confirms only an unconfirmed account, once", () => {
    const r = createAccount({ email: "g@gmail.com", via: "google" });
    assert.ok("account" in r);
    const confirmed = confirmGoogle(r.account.id);
    assert.ok(confirmed && confirmed.confirmedAt);
    /* Idempotent: a second call changes nothing and returns null. */
    assert.equal(confirmGoogle(r.account.id), null);
    assert.equal(acct("g@gmail.com")!.confirmedAt, confirmed!.confirmedAt);
  });
  test("a non-existent account is refused", () => {
    assert.equal(confirmGoogle("acc-nope"), null);
  });
});
