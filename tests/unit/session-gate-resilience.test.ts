/* PM 2026-12-24: a user (sinha.shrimi@gmail.com) who had answered every
   onboarding question was LOGGED OUT when the last question routed to
   /onboarding/review - she landed on /login instead of the profile/summary
   approval screen.
 *
 * Path: /onboarding/layout.tsx gates every /onboarding/* render with
   requireUser(). That navigation can land on a COLD lambda, where the
   session and account are hydrated from Supabase. The reads were
   non-strict (sbSelect answers [] on a transient failure - indistinguishable
   from "no such row"), so a hiccup read as account=null, or as
   confirmed_at=null (production confirms at sign-up, but that write is a
   queued mirror task the read can lag), and requireUser redirected to
   /login.
 *
 * Fix, pinned here: strict (throwing) session/account reads with retries in
   sessionAccountHydrated, and a strict retried confirmed_at re-read in
   requireUser - a definitive null in production with a valid session is
   mirror lag and passes (the row is repaired); a definitive null in
   development still redirects (the email-link flow owns that gate); a
   database that cannot be reached at all never bounces a signed-in user. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FE, p), "utf8");

const PERSIST = read("lib/persist.ts");
const AUTH = read("lib/auth.ts");
const SESSION = read("lib/session.ts");

describe("strict session reads exist and throw on failure", () => {
  test("fetchSessionByTokenStrict / fetchAccountByIdStrict use sbSelectStrict", () => {
    const s = PERSIST.slice(PERSIST.indexOf("export async function fetchSessionByTokenStrict"), PERSIST.indexOf("export async function fetchAccountByIdStrict"));
    assert.match(s, /sbSelectStrict\("sessions"/);
    assert.match(s, /sbSelectStrict\("accounts"/);
    const a = PERSIST.slice(PERSIST.indexOf("export async function fetchAccountByIdStrict"), PERSIST.indexOf("export async function fetchSessionByTokenStrict") > PERSIST.indexOf("export async function fetchAccountByIdStrict") ? PERSIST.indexOf("export async function fetchAccountByIdStrict") + 900 : undefined);
    assert.match(a, /sbSelectStrict\("accounts"/);
  });
});

describe("sessionAccountHydrated waits out transient failures instead of reading them as 'no session'", () => {
  test("the cold-lambda retry loop uses the strict reads and catches per attempt", () => {
    const fn = AUTH.slice(AUTH.indexOf("export async function sessionAccountHydrated"));
    assert.match(fn, /persist\.fetchSessionByTokenStrict\(token\)/);
    assert.match(fn, /persist\.fetchAccountByIdStrict\(s\.accountId\)/);
    assert.match(fn, /for \(let attempt = 0; attempt < 8 && !account; attempt\+\+\)/);
    assert.match(fn, /setTimeout\(r, 600\)/);
    assert.match(fn, /catch \(e\) \{\s*console\.error\("\[auth\] session hydration read failed, retrying:"/);
  });

  test("the non-strict reads are no longer used on this path", () => {
    const fn = AUTH.slice(AUTH.indexOf("export async function sessionAccountHydrated"));
    assert.doesNotMatch(fn, /persist\.fetchSessionByToken\(token\)/);
    assert.doesNotMatch(fn, /persist\.fetchAccountById\(s\.accountId\)/);
  });
});

describe("requireUser never bounces a signed-in user over mirror lag", () => {
  test("a hydrated account with confirmedAt=null triggers a strict retried re-read", () => {
    const gate = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.match(gate, /if \(account && !account\.confirmedAt\) \{/);
    assert.match(gate, /fetchAccountByIdStrict\(account\.id\)/);
    assert.match(gate, /for \(let attempt = 0; attempt < 4; attempt\+\+\)/);
  });

  test("definitive null in production passes (mirror lag) and repairs the row", () => {
    assert.match(SESSION, /process\.env\.NODE_ENV === "production"[\s\S]*?persist\.mirror\(\(\) => persist\.persistAccount\(account\)\)/);
  });

  test("database unreachable passes the gate with a loud log", () => {
    assert.match(SESSION, /confirmed_at read failed 4x, passing the gate/);
  });

  test("the /login redirect still exists for genuinely unauthenticated requests", () => {
    assert.match(SESSION, /if \(!account \|\| !account\.confirmedAt\) redirect\("\/login"\);/);
  });
});

describe("PM 2026-12-24: the landing page never bounces a finished user to /onboarding", () => {
  test("the landing decides /home vs /onboarding from the persisted marker, strictly", () => {
    const PAGE = readFileSync(join(FE, "app", "page.tsx"), "utf8");
    assert.match(PAGE, /fetchProfileConfirmedAtStrict\(account\.userId\)/);
    assert.match(PAGE, /for \(let attempt = 0; attempt < 4; attempt\+\+\)/);
    assert.match(PAGE, /store\.markOnboardingCompleted\(confirmedAt\);\s*\n\s*dest = "\/home"/);
    assert.match(PAGE, /completion-marker read failed 4x, sending signed-in user to \/home/);
    /* the raw in-memory check alone is no longer the decider */
    assert.doesNotMatch(PAGE, /redirect\(store\.hasCompletedOnboarding\(\) \? "\/home" : "\/onboarding"\)/);
  });
});

describe("PM 2026-12-24: account deletion is durable in the database", () => {
  test("deleteAccountAction AWAITS the deletion write, not a fire-and-forget mirror", () => {
    const ACTIONS = readFileSync(join(FE, "lib", "actions.ts"), "utf8");
    const body = ACTIONS.slice(ACTIONS.indexOf("export async function deleteAccountAction"));
    assert.match(body, /await persist\.persistAccountDeletion\(account\.userId, at\)/);
    assert.match(body, /persist\.mirror\(\(\) => persist\.persistAccountDeletion/); // fallback retry only
    assert.ok(body.indexOf("await persist.persistAccountDeletion") < body.indexOf("await clearSessionCookie()"),
      "the write lands before the session is cleared");
  });

  test("persistAccountDeletion also removes the accounts row (no sign-back-in)", () => {
    const P = readFileSync(join(FE, "lib", "persist.ts"), "utf8");
    const fn = P.slice(P.indexOf("export async function persistAccountDeletion"));
    /* PM 2026-12-27: UPSERT now, not insert - account_deletions.user_id is
       the primary key, so a delete / revive-on-re-signup / delete again
       used to 409 and lose the second tombstone. */
    assert.match(fn, /sbUpsert\("account_deletions"/);
    assert.match(fn, /sbUpdate\("users"[\s\S]*?deleted_at/);
    assert.match(fn, /sbDelete\("accounts", `user_id=eq\.\$\{encodeURIComponent\(userId\)\}`\)/);
    assert.match(fn, /const tables = \["sessions", "search_events"/);
    /* PROVEN against the live database: the accounts delete returned 409
       23503 while a confirm_tokens row referenced it, sbDelete swallowed
       the failure, and the account survived every deletion - able to sign
       back in, which R-29 forbids. The token must go first. */
    const tokens = fn.indexOf('sbDelete("confirm_tokens"');
    const accounts = fn.indexOf('sbDelete("accounts"');
    assert.ok(tokens !== -1 && tokens < accounts,
      "confirm_tokens must be deleted before accounts, or the FK blocks it");
  });
});

describe("PM 2026-12-24: the session row is written AWAITED at every sign-in", () => {
  test("signupAction, loginAction (both) and the Google callback await persistSession", () => {
    const ACTIONS = readFileSync(join(FE, "lib", "actions.ts"), "utf8");
    const sign = ACTIONS.slice(ACTIONS.indexOf("export async function signupAction"), ACTIONS.indexOf("export async function loginAction"));
    assert.match(sign, /await persist\.persistSession\(account\.userId, token/);
    const logins = ACTIONS.split("await persist.mirrorIdle();").length - 1;
    assert.ok(logins >= 2, "both login paths await persistSession");
    assert.ok((ACTIONS.match(/await persist\.persistSession\(result\.account\.userId, token/g) ?? []).length >= 2);
    const CB = readFileSync(join(FE, "app", "api", "auth", "google", "callback", "route.ts"), "utf8");
    assert.ok((CB.match(/await persistSession\(/g) ?? []).length >= 2, "google callback (existing + new account)");
  });

  test("the awaited write happens BEFORE the redirect", () => {
    const ACTIONS = readFileSync(join(FE, "lib", "actions.ts"), "utf8");
    const sign = ACTIONS.slice(ACTIONS.indexOf("export async function signupAction"), ACTIONS.indexOf("export async function loginAction"));
    assert.ok(sign.indexOf("await persist.persistSession") < sign.indexOf('redirect("/onboarding")'));
  });
});

test("the completion marker is written STRICTLY (awaited, retried) at complete (PM 2026-12-24 bookmark bounce)", () => {
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "onboarding", "complete", "route.ts"),
    "utf8",
  );
  assert.ok(route.includes("persistConfirmedAtStrict"),
    "complete route calls persistConfirmedAtStrict");
  assert.ok(/for \(let attempt = 0; attempt < 3 && !marked; attempt\+\+\)/.test(route),
    "the marker write is retried");
  const iIdle = route.indexOf("await mirrorIdle(8_000)");
  const iMark = route.indexOf("persistConfirmedAtStrict(currentUser().id");
  const iOk = route.indexOf("NextResponse.json({ ok: true })");
  assert.ok(iIdle !== -1 && iMark !== -1 && iOk !== -1 && iIdle < iMark && iMark < iOk,
    "mirror drained, then the marker is strictly written, THEN the ok response");
});

test("sbUpsertStrict throws on failure, unlike the swallowing mirror request", () => {
  const sup = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "supabase.ts"),
    "utf8",
  );
  const strict = sup.slice(sup.indexOf("export async function sbUpsertStrict"));
  assert.match(strict, /if \(!res\.ok\) \{[\s\S]*?throw new Error\(/, "sbUpsertStrict throws on HTTP error");
});

test("requireUser repairs a lost completion marker via persisted answers instead of bouncing", () => {
  const sess = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "session.ts"),
    "utf8",
  );
  assert.ok(sess.includes("hasCompletionEvidenceStrict"),
    "requireUser probes completion evidence when the marker reads null");
  assert.match(sess, /if \(answered\) \{[\s\S]*?store\.markOnboardingCompleted\(repairedAt\)/,
    "a finished-but-unmarked user is marked completed (gate passes)");
  assert.match(sess, /await persistConfirmedAtStrict\(account\.userId, repairedAt\)/,
    "and the marker is repaired in the database");
});

test("the lost-marker repair accepts stacked completion evidence (PM 2026-12-24 housing-ask bounce)", () => {
  const persist = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"),
    "utf8",
  );
  assert.ok(persist.includes("hasCompletionEvidenceStrict"), "evidence probe exists");
  assert.match(persist, /if \(await hasOnboardingAnswersStrict\(userId\)\) return true;/);
  assert.match(persist, /if \(await hasAiDraftStrict\(userId\)\) return true;/);
  assert.match(persist, /unansweredQuestions\(draft\.answers\)\.length === 0/,
    "a fully-answered persisted draft also counts as finished");
  const sess = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "session.ts"),
    "utf8",
  );
  assert.ok(sess.includes("hasCompletionEvidenceStrict(account.userId)"),
    "requireUser repairs via the stacked evidence probe");
});
