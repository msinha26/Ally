/* PM report 2026-12-10: the Welcome back screen, "Those details don't
   match" on credentials the person believed were right, a bare
   "[object Event]" in the console, and a completely unstyled page.

   WHAT WAS AND WAS NOT A DEFECT, checked rather than assumed. The auth
   path is sound: email is normalised on both sides (signing up as
   "Test123@Test.com" and logging in as "test123@test.com" works), the
   scrypt verify is sound, and an account created in one process logs in
   from the next, so a dev-server restart does not lose it. The unstyled
   page and the console Event are one thing, not two: /login serves a
   stylesheet link and its card markup at head, so that screenshot is an
   asset that failed to load in the browser, not a layout to redesign.

   The one real dead end: an account created through Google has NO
   password by design, so every password attempt on it returns "mismatch"
   with nothing to try next. The message now names the way out. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAccount, confirmAccount, authenticate, authenticateGoogle, accountCount } from "../../src/frontend/lib/auth.ts";
import { db, resetStore } from "../../src/frontend/lib/store.ts";

const LOGIN = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "login", "page.tsx"), "utf8");

const signUp = (email: string, password: string) => {
  const made = createAccount({ email, password, via: "email" });
  if ("error" in made) throw new Error(made.error);
  const token = db().confirmTokens.at(-1)!.token;
  const ok = confirmAccount(token);
  if ("error" in ok) throw new Error(ok.error);
  return ok.account;
};

describe("logging back in with the address and password you signed up with", () => {
  test("the password you signed up with is accepted", () => {
    resetStore();
    signUp("tanu@example.in", "Correct-Horse-9");
    const r = authenticate("tanu@example.in", "Correct-Horse-9");
    assert.ok(!("error" in r), "a correct password must not be refused");
  });

  test("the address is not case sensitive, either way round", () => {
    resetStore();
    signUp("Tanu.M@Example.in", "Correct-Horse-9");
    assert.ok(!("error" in authenticate("tanu.m@example.in", "Correct-Horse-9")));
    assert.ok(!("error" in authenticate("  TANU.M@EXAMPLE.IN  ", "Correct-Horse-9")));
  });

  test("a wrong password and an unknown address answer the SAME way", () => {
    resetStore();
    signUp("tanu@example.in", "Correct-Horse-9");
    const wrong = authenticate("tanu@example.in", "not-the-password");
    const unknown = authenticate("nobody@example.in", "not-the-password");
    assert.deepEqual(wrong, unknown,
      "one answer for both, or this screen enumerates who is on Ally");
  });

  test("an unconfirmed account says so, and is NOT the mismatch message", () => {
    resetStore();
    const made = createAccount({ email: "new@example.in", password: "Correct-Horse-9", via: "email" });
    if ("error" in made) throw new Error(made.error);
    const r = authenticate("new@example.in", "Correct-Horse-9");
    assert.deepEqual(r, { error: "unconfirmed" },
      "a person who never clicked the link must not be told their details are wrong");
  });
});

describe("the Google dead end the report landed in", () => {
  test("a Google account has no password, so a password can never work", () => {
    resetStore();
    const made = createAccount({ email: "g@example.in", via: "google" });
    if ("error" in made) throw new Error(made.error);
    confirmAccount(db().confirmTokens.at(-1)!.token);
    assert.deepEqual(authenticate("g@example.in", "anything-at-all"), { error: "mismatch" });
    assert.ok(!("error" in authenticateGoogle("g@example.in")), "Google is the way in");
  });

  test("the mismatch message names that way out", () => {
    assert.ok(/If you signed up with Google/.test(LOGIN),
      "a person stuck on a Google account needs somewhere to go");
    assert.ok(/that account has no password/.test(LOGIN));
  });

  test("it is said for EVERY mismatch, never only for a Google address", () => {
    /* Saying it only when the address is a Google one would reveal that the
       address exists - the enumeration auth.authenticate returns one answer
       to prevent. The hint lives inside the single mismatch branch. */
    const branch = LOGIN.slice(LOGIN.indexOf('error === "mismatch"'),
                               LOGIN.indexOf('error === "unconfirmed"'));
    assert.ok(branch.includes("If you signed up with Google"),
      "the hint must sit in the one generic mismatch branch");
    assert.ok(!/error === "use_google"|isGoogleAccount|via === "google"/.test(LOGIN),
      "the screen must never branch on whether the address is a Google one");
  });
});

/* PM 2026-12-13, on how the failing account was made: "create account using
   test email" - so email and password, not Google. The whole sequence was
   then reproduced end to end (sign up, confirm, onboarding, SAVE the
   profile, log back in) and it passes, which means the account was simply
   not in the process being logged in to.

   That has one common cause in development, and it is invisible from the
   outside: the dev snapshot is written to process.cwd(), so a sign-up made
   under one checkout does not exist under another, and the screen says
   exactly what it says for a wrong password. The SCREEN must keep saying
   one thing - anything else enumerates who is on Ally - so the server log
   is where the difference is told. */
describe("the whole sequence the PM described, end to end", () => {
  test("sign up, confirm, save the profile, log back in", async () => {
    const { db, applyOnboardingAnswers, setActingUser, resetStore } =
      await import("../../src/frontend/lib/store.ts");
    resetStore();
    const made = createAccount({ email: "test123@test.com", password: "Test-1234-abcd", via: "email" });
    if ("error" in made) throw new Error(made.error);
    const ok = confirmAccount(db().confirmTokens.at(-1)!.token);
    if ("error" in ok) throw new Error(ok.error);
    setActingUser(ok.account.userId);
    applyOnboardingAnswers({ name: "Tanu", city: "Kohima" }, "A summary.", "Public.");
    assert.ok(!("error" in authenticate("test123@test.com", "Test-1234-abcd")),
      "saving the profile must not cost the person their account");
  });

  test("a sign-up shorter than the minimum never becomes an account", () => {
    const short = createAccount({ email: "short@test.com", password: "Test-1234", via: "email" });
    assert.deepEqual(short, { error: "weak_password" },
      "and the screen says 'Use at least 12 characters', so this is never silent");
  });

  test("the process can say how many accounts it holds, for the dev log only", () => {
    assert.equal(typeof accountCount(), "number");
    const actions = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "actions.ts"), "utf8");
    assert.ok(actions.includes('process.env.NODE_ENV !== "production"'),
      "the diagnostic never runs in production");
    assert.ok(actions.includes("NO ACCOUNT for") && actions.includes("WRONG PASSWORD for"),
      "the log distinguishes the two causes the screen deliberately cannot");
    assert.ok(!LOGIN.includes("NO ACCOUNT for"),
      "and none of it reaches the screen, which would enumerate who is on Ally");
  });
});

const F = (...parts: string[]) => readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...parts), "utf8");

describe("PM 2026-12-24 URGENT: a transient marker-read failure must not bounce a signed-in user to /onboarding", () => {
  const SESSION = F("lib", "session.ts");
  const SUPABASE = F("lib", "supabase.ts");

  test("requireUser reads the completion marker with a STRICT read and retries 4x", () => {
    const req = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.match(req, /fetchProfileConfirmedAtStrict\(account\.userId\)/);
    assert.match(req, /for \(let attempt = 0; attempt < 4; attempt\+\+\)/);
    assert.match(req, /setTimeout\(r, 400\)/);
  });

  test("only a definitive empty answer means 'not done'; persistent DB failure passes the gate (logged)", () => {
    const req = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.match(req, /if \(confirmedAt\) \{\s*\n\s*store\.markOnboardingCompleted\(confirmedAt\);\s*\n\s*\} else if \(lastError\) \{/);
    assert.match(req, /passing the gate/);
  });

  test("sbSelect still answers [] on failure (reads never break a page); sbSelectStrict throws", () => {
    assert.match(SUPABASE, /export async function sbSelect\([\s\S]*?sbSelectStrict\(table, query\)\.catch/);
    const strict = SUPABASE.slice(SUPABASE.indexOf("export async function sbSelectStrict"));
    assert.match(strict, /if \(!res\.ok\) \{\s*\n[\s\S]*?throw new Error\(`supabase \$\{table\} GET/);
  });

  test("persist exposes the strict marker read alongside the tolerant one", () => {
    const P = F("lib", "persist.ts");
    assert.match(P, /export async function fetchProfileConfirmedAtStrict\(userId: string\)/);
    assert.match(P, /sbSelectStrict\(\s*\n?\s*"profiles"/);
  });
});

describe("PM 2026-12-24: a gibberish landmark never produces an error screen", () => {
  test("setSearchLandmarkAction catches a failed resolve - 'abx' just means not placed", () => {
    const A = F("lib", "actions.ts");
    const fn = A.slice(A.indexOf("export async function setSearchLandmarkAction"), A.indexOf("/* -------------------------------------------------------------- feedback"));
    assert.match(fn, /try \{\s*\n\s*\(\{ areaId \} = await store\.resolveLandmark\(text\)\);\s*\n\s*\} catch/);
    assert.match(fn, /store\.setSearchFromLandmark\(text, areaId, seq\)/, "still stores the text with areaId null");
  });

  test("the error boundary reloads once on a stale Server Action id (deploy skew), resets otherwise", () => {
    const E = F("app", "error.tsx");
    assert.match(E, /was not found on the server\|Failed to find Server Action/i);
    assert.match(E, /window\.location\.reload\(\)/);
    assert.match(E, /sessionStorage\.getItem\("ally-reloaded-for-action"\)/, "reloads at most once");
  });
});

describe("PM 2026-12-24 URGENT: Home must not render empty on a cold lambda", () => {
  test("the home page bounds the areas fetch at 5s instead of awaiting the whole live chain", () => {
    const H = F("app", "(app)", "home", "page.tsx");
    assert.match(H, /await Promise\.race\(\[\s*\n\s*areas\.getAreas\(\)\.catch\(\(\) => \[\]\),\s*\n\s*new Promise\(\(r\) => setTimeout\(r, 5_000\)\),\s*\n\s*\]\);/,
      "a slow/failed cold-lambda fetch loses the race; rails read the snapshot");
    assert.ok(!/await areas\.getAreas\(\);/.test(H), "the unbounded await is gone");
  });

  test("the chat bubble trims trailing newlines and the thumbs row sits tight (no line gap)", () => {
    const C = F("components", "HomeChatbot.tsx");
    assert.match(C, /m\.text\.replace\(\/\\n\+\$\/, ""\)/);
    assert.match(C, /gap: 8, marginTop: 2 \}\}/);
    assert.match(C, /is-answered" style=\{\{ display: "inline-flex", marginTop: 2 \}\}/);
  });
});
