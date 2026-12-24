/* ===========================================================================
   Accounts, confirmation and sessions.

   WHAT IS STUBBED
     email delivery (lib/mail.ts), and the Google hand-off when
     GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET are unset, which asks
     for the address instead of running OAuth. With the key pair present the
     real flow is lib/google-oauth.ts plus the two /api/auth/google/ routes.

   WHAT IS REAL
     scrypt password hashing with a per-account salt, single-use expiring
     confirmation tokens, opaque session tokens, and the role derivation -
     which reads the email and nothing a client can send (items 23 to 25).

   This module has NO next/headers import on purpose, so it can be tested
   under plain node. The request-bound half - the cookie and the redirect -
   is in lib/session.ts.
   =========================================================================== */

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "./store.ts";
import * as store from "./store.ts";
import { sendConfirmationEmail } from "./mail.ts";
import * as persist from "./persist.ts";
import { supabaseOn } from "./supabase.ts";
import * as rules from "./rules.ts";
import type { Account, User } from "./types";

export const MIN_PASSWORD = 12;
const CONFIRM_TTL_MS = 48 * 3_600_000;
/** Matches the cookie's own lifetime, so the server does not keep honouring a
    token the browser was told to forget. */
export const SESSION_TTL_MS = 30 * 86_400_000;

/* --------------------------------------------------------------- passwords -- */

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(pw, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/* ---------------------------------------------------------------- accounts -- */

const norm = (e: string) => e.trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function accountByEmail(email: string): Account | undefined {
  return db().accounts.find((a) => a.email === norm(email));
}

/** How many accounts this process holds. For the development login log
    only - it never reaches a screen, so it cannot enumerate anyone. */
export function accountCount(): number {
  return db().accounts.length;
}

export function accountById(id: string): Account | undefined {
  return db().accounts.find((a) => a.id === id);
}

export type CreateAccountError = "taken" | "invalid_email" | "weak_password";

export function createAccount(input: { email: string; password?: string; via: "email" | "google" }):
  | { account: Account; token: string }
  | { error: CreateAccountError } {
  const email = norm(input.email);
  if (!EMAIL_RE.test(email)) return { error: "invalid_email" };
  if (input.via === "email" && (input.password ?? "").length < MIN_PASSWORD) {
    return { error: "weak_password" };
  }
  if (accountByEmail(email)) return { error: "taken" };

  const user = newcomerFor(email);
  const account: Account = {
    id: `acc-${db().accounts.length + 1}-${randomBytes(3).toString("hex")}`,
    email,
    passwordHash: input.password ? hashPassword(input.password) : null,
    via: input.via,
    confirmedAt: null,
    userId: user.id,
    createdAt: new Date().toISOString(),
  };
  db().accounts.push(account);
  /* Production runs on stateless lambdas: the account must reach Supabase or
     the next request (on another instance) cannot find it. */
  persist.mirror(() => persist.persistAccount(account));

  /* Both ways in get a confirmation email, Google included (item 1). */
  const token = mintConfirmToken(account.id);
  sendConfirmationEmail(email, `/signup/confirm?token=${token}`);
  return { account, token };
}

/* ------------------------------------------- supabase read-back (production) --
 * The in-process store is the working copy; in production each Netlify lambda
 * starts empty, so auth rows are pulled from Supabase once per process and
 * force-refreshed on the auth entry points (sign-up, login, confirm, resend). */

let authHydrated = false;

export async function hydrateAuth(force = false): Promise<void> {
  if (!supabaseOn()) return;
  if (authHydrated && !force) return;
  const [accounts, tokens, sessionRows] = await Promise.all([
    persist.fetchAccounts(),
    persist.fetchConfirmTokens(),
    persist.fetchSessions(),
  ]);
  const d = db();
  for (const a of accounts) {
    if (!d.accounts.find((x) => x.id === a.id)) d.accounts.push(a as Account);
    /* A cold lambda has an empty domain store: re-provision the person's
       user graph (profile, plan, settings) so app screens can render. */
    if (!d.users.find((x) => x.id === a.userId)) {
      newcomerFor(a.email);
    }
  }
  for (const t of tokens) {
    if (!d.confirmTokens.find((x) => x.token === t.token)) {
      d.confirmTokens.push({ token: t.token, accountId: t.accountId, expiresAt: t.expiresAt, usedAt: t.usedAt });
    }
  }
  for (const s of sessionRows) {
    if (!d.sessions.find((x) => x.token === s.token)) d.sessions.push(s);
  }
  authHydrated = true;
}

/** A fresh newcomer: pre-consent, pre-onboarding, unverified, no Lanterns. */
function newcomerFor(email: string): User {
  const handle = email.split("@")[0].replace(/[^a-zA-Z0-9]/g, " ").trim() || "Friend";
  const displayName = handle.charAt(0).toUpperCase() + handle.slice(1);
  const u: User = {
    id: `u-${createHash("sha256").update(email).digest("hex").slice(0, 8)}`,
    email,
    displayName,
    initials: displayName.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase() || "AL",
    /* PM rule 2026-12-09, verbatim: "Remove ALL the seeded Bangalore data
       from the Plan screen. Only show data fror the city the user moved
       to." A fresh account has not named a city yet, so it has NO city:
       nothing (the plan above all) may assume Bengaluru for them. The
       onboarding answer sets the city; until then every surface says
       "your city" and shows no other city's data. The areas registry
       still falls back to its continuity list behind the scenes so the
       app works before onboarding, but no city NAME is shown from it. */
    cityId: null,
    homeAreaId: null,
    anchorAreaId: null,
    searchAreaId: null,
    /* The name beside each id, so a dead id heals from cold - see
       types.ts. Nothing is picked yet, so all three are null. */
    homeAreaName: null,
    anchorAreaName: null,
    searchAreaName: null,
    searchLandmark: null,
    searchOrigin: null,
    searchSeq: 0,
    status: "pending_consent",
    memberKind: "newcomer",
    staffRole: null,
    arrivedOn: null,
    verificationState: "unverified",
    verificationDueAt: rules.verificationDueAt(new Date()).toISOString(),
    accountFlags: [],
    lanterns: 0,
    yearsInCity: 0,
    languages: [],
    interests: [],
    publicSummary: { summary: "", visible: false, agreedAt: null },
  };
  db().users.push(u);
  /* A User on its own is not a usable account: every screen reads a profile,
     connections, check-in settings and a plan. */
  store.provisionUser(u.id, email);
  /* The users row must land in Supabase BEFORE any session row: sessions.user_id
     has a foreign key into users(id), so without this the login session insert
     400s and a cold lambda can never resolve the session. The mirror queue is
     ordered, so this runs before the session write queued later at sign-in. */
  persist.mirror(() => persist.persistUser({
    id: u.id, email: u.email, name: u.displayName, isNew: true,
  }));
  return u;
}

function mintConfirmToken(accountId: string): string {
  const token = randomBytes(24).toString("hex");
  const row = {
    token,
    accountId,
    expiresAt: new Date(Date.now() + CONFIRM_TTL_MS).toISOString(),
    usedAt: null,
  };
  db().confirmTokens.push(row);
  persist.mirror(() => persist.persistConfirmToken(row));
  return token;
}

export function confirmAccount(token: string):
  | { account: Account }
  | { error: "invalid" | "expired" | "used" } {
  const row = db().confirmTokens.find((t) => t.token === token);
  if (!row) return { error: "invalid" };
  const account = accountById(row.accountId);
  if (!account) return { error: "invalid" };
  /* Idempotent success: a link opened twice (double-click, a retried
     request) must land the person signed in, not on an error page. */
  if (row.usedAt && account.confirmedAt) return { account };
  if (row.usedAt) return { error: "used" };
  if (new Date(row.expiresAt) < new Date()) return { error: "expired" };

  row.usedAt = new Date().toISOString();
  account.confirmedAt = new Date().toISOString();
  persist.mirror(async () => {
    await persist.persistConfirmToken(row);
    await persist.persistAccount(account);
  });
  return { account };
}

/** Confirm an account directly (no token): used in production sign-up,
 *  where no mail server exists so the emailed link would never arrive. */
export function confirmAccountById(accountId: string): Account | null {
  const account = accountById(accountId);
  if (!account) return null;
  if (account.confirmedAt) return account;
  account.confirmedAt = new Date().toISOString();
  persist.mirror(() => persist.persistAccount(account));
  return account;
}

export function resendConfirmation(email: string): void {
  const account = accountByEmail(email);
  /* Silent when there is nothing to send. Saying "no such account" here would
     confirm which addresses exist. */
  if (!account || account.confirmedAt) return;
  const token = mintConfirmToken(account.id);
  sendConfirmationEmail(account.email, `/signup/confirm?token=${token}`);
}

/* -------------------------------------------------- google confirmation -- */

/**
 * The address a Google account stands on is confirmed by Google itself
 * (`email_verified` in the checked id_token, lib/google-oauth.ts), which is
 * the same proof the emailed link asks for. Recorded with its own path so an
 * audit can tell a Google-confirmed account from a link-confirmed one.
 */
export function confirmViaGoogle(accountId: string): Account | null {
  const account = accountById(accountId);
  if (!account || account.confirmedAt) return null;
  account.confirmedAt = new Date().toISOString();
  persist.mirror(() => persist.persistAccount(account));
  return account;
}

/* ------------------------------------------------------------------- login -- */

export function authenticate(email: string, password: string):
  | { account: Account }
  | { error: "mismatch" | "unconfirmed" } {
  const account = accountByEmail(email);
  /* One answer for an unknown address and for a wrong password, so this cannot
     be used to enumerate who is on Ally. */
  if (!account || !verifyPassword(password, account.passwordHash)) return { error: "mismatch" };
  if (!account.confirmedAt) return { error: "unconfirmed" };
  return { account };
}

/**
 * Signing in again through the Google stub. An account created that way has
 * no password by design, so an address is all there is to go on - which is
 * exactly as strong as the sign-up stub it mirrors, and no stronger. An
 * account created with a password is NOT reachable this way: that would turn
 * a known address into a bypass of its password.
 */
export function authenticateGoogle(email: string):
  | { account: Account }
  | { error: "mismatch" | "unconfirmed" } {
  const account = accountByEmail(email);
  if (!account || account.via !== "google" || account.passwordHash !== null) {
    return { error: "mismatch" };
  }
  if (!account.confirmedAt) return { error: "unconfirmed" };
  return { account };
}

/* ---------------------------------------------------------------- sessions -- */

export function startSession(accountId: string): string {
  const token = randomBytes(32).toString("hex");
  const createdAt = new Date().toISOString();
  db().sessions.push({ token, accountId, createdAt });
  /* PM 2026-12-16 (constitutional audit): the login/session is stored in
     the database with its date-time, so the trace starts at "user logged
     in at this moment". account_id rides along so a fresh lambda can resolve
     the session without the uuid round-trip. */
  const account = db().accounts.find((a) => a.id === accountId);
  if (account) {
    persist.mirror(() => persist.persistSession(account.userId, token, createdAt, accountId));
  }
  return token;
}

export function sessionAccount(token: string | undefined, now = new Date()): Account | null {
  if (!token) return null;
  const s = db().sessions.find((x) => x.token === token);
  if (!s) return null;
  /* Expiry is enforced here, not only by the cookie's maxAge: a token copied
     out of a cookie jar must stop working too. */
  if (now.getTime() - new Date(s.createdAt).getTime() > SESSION_TTL_MS) {
    endSession(token);
    return null;
  }
  return accountById(s.accountId) ?? null;
}

/** Async variant for request handlers: hydrates auth from Supabase first, and
 * when the token is still unknown (a different lambda issued it), force-refreshes
 * from the database before answering. Supabase reads can lag the write by a
 * moment, so a miss is retried once after a short pause. */
export async function sessionAccountHydrated(token: string | undefined): Promise<Account | null> {
  if (!token) return null;
  await hydrateAuth(false);
  let account = sessionAccount(token);
  if (!account && supabaseOn()) {
    /* Cold lambda: resolve just this session and its account with two targeted
       reads, retrying briefly - the mirror writes may still be in flight.

       PM 2026-12-24: those reads are now STRICT (they throw on failure) and
       retried, so a transient Supabase hiccup on a cold lambda is waited out
       instead of reading as "no such session" - which made requireUser bounce
       a fully signed-in user to /login the moment the review screen loaded
       after the last onboarding question. */
    /* PM 2026-12-24: 8 attempts x 600 ms (~5 s) - a signed-in user finishing
       onboarding was still bounced to /login when the review navigation hit
       a cold lambda and Supabase was merely SLOW (not down): 6 x 500 ms gave
       up too early and read the lag as "no session". */
    for (let attempt = 0; attempt < 8 && !account; attempt++) {
      try {
        const s = await persist.fetchSessionByTokenStrict(token);
        if (s) {
          const d = db();
          if (!d.sessions.find((x) => x.token === s.token)) d.sessions.push(s);
          const a = await persist.fetchAccountByIdStrict(s.accountId);
          if (a && !d.accounts.find((x) => x.id === a.id)) {
            d.accounts.push(a as Account);
            if (!d.users.find((x) => x.id === a.userId)) newcomerFor(a.email);
          }
        }
      } catch (e) {
        console.error("[auth] session hydration read failed, retrying:", e instanceof Error ? e.message : e);
      }
      account = sessionAccount(token);
      if (!account) await new Promise((r) => setTimeout(r, 600));
    }
    if (!account) await hydrateAuth(true);
    account = sessionAccount(token);
  }
  return account;
}

export function endSession(token: string): void {
  db().sessions = db().sessions.filter((s) => s.token !== token);
  persist.mirror(() => persist.deleteSession(token));
}
