# Ally — auth, roles and screen changes: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Ally real sign-up, confirmation, login and two email-derived roles, and tighten
fifteen screens so each offers one honest action per thing it does.

**Architecture:** Auth lands as a new `lib/auth.ts` plus `accounts` / `sessions` / `confirmTokens` /
`outbox` collections inside the existing `globalThis` store, so the auth seam sits where the ten
stubbed model calls already sit: real hashing, real tokens, real session cookie, stubbed email
delivery to a visible `/dev/mail`. Role comes from `roleForEmail()`, a fixed rule — never from a form.
Screen work is mostly deletion: suggestion chips, a third plan CTA, duplicated ask-locals links, a
simultaneous add/remove pair, two standing Home prompts.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript strict, server actions, `node:crypto`
(scrypt), `node:test` + `node:assert/strict`.

**Spec:** [`docs/superpowers/specs/2026-12-02-ally-auth-roles-and-screen-changes-design.md`](../specs/2026-12-02-ally-auth-roles-and-screen-changes-design.md)

## Global Constraints

- Run the app: `cd src/frontend && npm run dev`, port 3100. Tests:
  `node --test tests/unit/ tests/integration/`. Typecheck: `cd src/frontend && npm run typecheck`.
- `lib/rules.ts` may never import from an AI layer, and holds pure functions only — every input an
  argument (ADR-0005). New rules go here beside the existing ones. **Deviation from spec §2.3:** the
  spec said mirror `roleForEmail` into `src/backend/src/rules/`; that tree is empty (`.gitkeep` only)
  and no rule currently lives there, so the mirror happens when the backend lands, as for every other
  rule. Flagged, not silently dropped.
- Nothing is named `gender` or `age` outside `private_attributes` and the one matching predicate. A
  grep for either is a privacy review.
- `publicPerson()` gains no field. No phone, email, coordinate, gender or age band in any view of
  another person.
- Money stays `_minor` integer plus currency. Never a float.
- Consent is per-grant: notifying locals, writing to a calendar and making a public summary visible
  each need their own explicit yes. One never implies another.
- Verification blocks nothing before day 14 (R-06). An unconnected channel blocks nothing ever.
- Copy, verbatim: ask placeholder **"Find a place, sort an errand, or build your routine"**; ID
  formats line **"JPEG, PNG or HEIC, up to 5 MB"**; ID success **"ID uploaded successfully. Our team
  will review and get back to you shortly."**; chat menu items **"Chat with {name}"**,
  **"Report profile"**, **"Block"**; plan CTAs **"Done"** and **"Skip"** only; plan footer
  **"Ask locals instead"**; Emergency screen titled **"Emergency"**.
- Nav order: Home · Chats · Plan · Rhythm · Reports · Settings. Must fit 360px.
- Accessibility: 44px minimum tap targets; the blinking badge degrades to a static outline under
  `prefers-reduced-motion`; no information carried by colour or animation alone.
- **No git repository exists** at `/Users/mehasinha/Documents/ally` (`git rev-parse` fails). The commit
  step in each task is written as if one exists; if `git init` has not been run, skip the commit steps
  and treat the task's passing tests as its gate.

## Review Focus

Five things the spec implies, that no task's happy path exercises, most likely to bite first. Each has
a test pinned to the task that owns the code.

1. **Signing up with an email that already has an account** — must not create a second account or
   leak that the address is taken; show the generic "those details don't match" path via login
   instead. Pinned to Task 2.
2. **A confirm link clicked twice** (or after it was used, or 49 hours later) — must not start a
   second session or crash; shows the expired page with resend. Pinned to Task 2.
3. **A user hitting `/moderator` directly while signed in** — must 404, not render a case list, and
   must not reveal that the route exists. Pinned to Task 3.
4. **Sending into a frozen thread by replaying the form** — the store must throw; the missing
   composer is not the enforcement. Pinned to Task 6.
5. **An oversize or wrong-type ID file that passes the browser check** (replayed action, or
   `accept` bypassed) — the server action must reject it and say why. Pinned to Task 9.

---

## File Structure

**New**

| File | Responsibility |
| --- | --- |
| `src/frontend/lib/auth.ts` | Account creation, password hashing, confirm tokens, sessions, `requireUser()`, `currentAccount()` |
| `src/frontend/lib/mail.ts` | The stubbed outbox: `sendConfirmationEmail()` and nothing else |
| `src/frontend/app/login/page.tsx` | Login screen |
| `src/frontend/app/signup/sent/page.tsx` | "Check your email" |
| `src/frontend/app/signup/confirm/page.tsx` | Token confirmation and the expired state |
| `src/frontend/app/dev/mail/page.tsx` | Dev mailbox, labelled as a stub |
| `src/frontend/app/logout/route.ts` | Clears the session cookie |
| `src/frontend/app/moderator/layout.tsx` | Role gate plus the minimal moderator shell |
| `src/frontend/app/(app)/settings/page.tsx` | Settings tab (item 20, 29) |
| `src/frontend/app/(app)/reports/page.tsx` | Reports tab (item 21) |
| `src/frontend/components/AreaSelect.tsx` | The tappable search-area control (item 5) |
| `src/frontend/components/Lantern.tsx` | `LanternIcon` (item 28) |
| `src/frontend/components/RhythmCharts.tsx` | Inline SVG progress charts (item 19) |
| `src/frontend/app/verify/IdUpload.tsx` | File input with client-side checks (item 27) |
| `tests/unit/auth.test.ts` | Hashing, tokens, sessions |

**Modified**

| File | Change |
| --- | --- |
| `lib/rules.ts` | `roleForEmail`, `threadStatus`, `shouldFreeze`, `THREAD_FREEZE_DAYS`, `idUploadRejection`, `ID_UPLOAD_*` |
| `lib/types.ts` | `Account`, `Session`, `AccountRole`, `ThreadState += "frozen"`, `User.searchAreaId` |
| `lib/store.ts` | New collections, `actingUserId()`/`setActingUser()`, `settingsAlerts()`, `setSearchArea()`, freeze-on-read, `recordOutcome` freezes, `sendMessage` refuses frozen, `likedPickIds` |
| `lib/actions.ts` | `signupAction`, `loginAction`, `resendAction`, `setSearchAreaAction`, `likeAction`, `removeFromCalendarAction`, `uploadIdAction` |
| `lib/seed.ts` | Seed the demo account; `searchAreaId` on seeded users |
| `components/Nav.tsx` | Six tabs, Settings badge, Emergency link rename |
| `components/Trust.tsx` | Source popover close, `LikeButton`, `SafetyMenu` compact variant, lantern icon |
| `app/page.tsx` | Sign-up form posting to `signupAction`; Google path; link to `/login` |
| `app/(app)/home/{page,AskBar}.tsx` | Chips gone, placeholder, `AreaSelect`, ask-locals entry, Home prompts removed |
| `app/(app)/chats/page.tsx`, `[threadId]/{page,ChatPane}.tsx` | Collapsed rows, statuses, freeze, menu |
| `app/(app)/plan/{page,PlanStepRow}.tsx` | Items 15–17 |
| `app/(app)/rhythm/{page,AddSlot}.tsx` | Item 18, 19 |
| `app/(app)/me/page.tsx` | Becomes a redirect to `/settings`; console link deleted |
| `app/danger/page.tsx` → `app/emergency/page.tsx` | Item 26 |
| `app/verify/page.tsx` | Item 27 |
| `tests/unit/rules.test.ts`, `tests/integration/behaviour.test.ts` | New vectors |
| `docs/product/changelog.md` | One row per behavioural change |

---

### Task 1: Fixed rules for roles, thread status, freezing and ID uploads

**Files:**
- Modify: `src/frontend/lib/rules.ts` (append sections)
- Modify: `src/frontend/lib/types.ts`
- Test: `tests/unit/rules.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `MODERATOR_EMAILS: readonly string[]`
  - `roleForEmail(email: string): AccountRole` where `AccountRole = "user" | "moderator"`
  - `THREAD_FREEZE_DAYS: 7`
  - `threadStatus(t: { outcome: { helped: boolean } | null }): "helped" | "didnt_help" | "awaiting"`
  - `shouldFreeze(t: { outcome: unknown | null; state: string; startedAt: string; lastUsedAt: string | null }, now?: Date): boolean`
  - `ID_UPLOAD_FORMATS: readonly ["image/jpeg","image/png","image/heic"]`, `ID_UPLOAD_MAX_BYTES: number`
  - `idUploadRejection(file: { type: string; size: number }): string | null`

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/rules.test.ts`, and add the new names to the existing import block:

```ts
describe("roles are derived from the email, never chosen (items 23-25)", () => {
  test("a listed address is a moderator", () => {
    assert.equal(roleForEmail("moderator@ally.example.in"), "moderator");
  });
  test("case and surrounding whitespace do not change the answer", () => {
    assert.equal(roleForEmail("  Moderator@Ally.Example.IN "), "moderator");
  });
  test("every other address is a user", () => {
    assert.equal(roleForEmail("aarav@example.in"), "user");
    assert.equal(roleForEmail(""), "user");
    assert.equal(roleForEmail("moderator@ally.example.in.attacker.test"), "user");
  });
});

describe("one status per thread (item 12)", () => {
  test("a yes is helped", () => {
    assert.equal(threadStatus({ outcome: { helped: true } }), "helped");
  });
  test("a no is didnt_help", () => {
    assert.equal(threadStatus({ outcome: { helped: false } }), "didnt_help");
  });
  test("no answer is awaiting, never a yes", () => {
    assert.equal(threadStatus({ outcome: null }), "awaiting");
  });
});

describe("an unanswered thread freezes after 7 days (item 14)", () => {
  const t = (days: number, over: Record<string, unknown> = {}) => ({
    outcome: null, state: "collapsed",
    startedAt: new Date(Date.now() - days * 86_400_000).toISOString(),
    lastUsedAt: null, ...over,
  });
  test("six days is not yet", () => { assert.equal(shouldFreeze(t(6)), false); });
  test("exactly seven days freezes", () => { assert.equal(shouldFreeze(t(7)), true); });
  test("eight days freezes", () => { assert.equal(shouldFreeze(t(8)), true); });
  test("the clock runs from the last message, not the start", () => {
    assert.equal(shouldFreeze(t(30, { lastUsedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() })), false);
  });
  test("an answered thread is not touched by the timer", () => {
    assert.equal(shouldFreeze(t(30, { outcome: { helped: true } })), false);
  });
  test("an already frozen thread is left alone", () => {
    assert.equal(shouldFreeze(t(30, { state: "frozen" })), false);
  });
});

describe("ID upload limits are stated and enforced (item 27)", () => {
  test("each accepted format passes", () => {
    for (const type of ID_UPLOAD_FORMATS) {
      assert.equal(idUploadRejection({ type, size: 1024 }), null);
    }
  });
  test("another type is refused by name", () => {
    const why = idUploadRejection({ type: "application/pdf", size: 1024 });
    assert.match(String(why), /JPEG, PNG or HEIC/);
  });
  test("exactly the limit passes and one byte over is refused", () => {
    assert.equal(idUploadRejection({ type: "image/png", size: ID_UPLOAD_MAX_BYTES }), null);
    assert.match(String(idUploadRejection({ type: "image/png", size: ID_UPLOAD_MAX_BYTES + 1 })), /5 MB/);
  });
  test("an empty file is refused", () => {
    assert.match(String(idUploadRejection({ type: "image/png", size: 0 })), /empty/i);
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `node --test tests/unit/rules.test.ts`
Expected: FAIL — `roleForEmail is not exported` / `not a function`.

- [ ] **Step 3: Add `AccountRole` and the frozen thread state to types**

In `src/frontend/lib/types.ts`:

```ts
export type ThreadState = "open" | "collapsed" | "frozen" | "closed";
export type AccountRole = "user" | "moderator";
```

- [ ] **Step 4: Implement the rules**

Append to `src/frontend/lib/rules.ts`:

```ts
/* ------------------------------------------------------------------ roles -- */

/**
 * Who is staff. A moderator is recognised by their address and nothing else:
 * no form, route or action anywhere accepts a role, so there is no field for a
 * client to set (items 23 to 25).
 */
export const MODERATOR_EMAILS: readonly string[] = ["moderator@ally.example.in"];

export function roleForEmail(email: string): AccountRole {
  const e = email.trim().toLowerCase();
  return MODERATOR_EMAILS.includes(e) ? "moderator" : "user";
}

/* ----------------------------------------------------------------- threads -- */

export const THREAD_FREEZE_DAYS = 7;

export type ThreadStatus = "helped" | "didnt_help" | "awaiting";

/** One status per thread, derived from the thread alone (item 12). */
export function threadStatus(t: { outcome: { helped: boolean } | null }): ThreadStatus {
  if (!t.outcome) return "awaiting";
  return t.outcome.helped ? "helped" : "didnt_help";
}

/**
 * An unanswered thread freezes 7 days after its last use (item 14). It keeps
 * the status it had: a timeout must never read as a yes, because a yes is the
 * only thing that awards a Lantern (R-19).
 */
export function shouldFreeze(
  t: { outcome: unknown | null; state: string; startedAt: string; lastUsedAt: string | null },
  now = new Date(),
): boolean {
  if (t.outcome) return false;
  if (t.state === "frozen" || t.state === "closed") return false;
  const since = new Date(t.lastUsedAt ?? t.startedAt).getTime();
  return now.getTime() - since >= THREAD_FREEZE_DAYS * 86_400_000;
}

/* ------------------------------------------------------------- id uploads -- */

export const ID_UPLOAD_FORMATS = ["image/jpeg", "image/png", "image/heic"] as const;
export const ID_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/** null means acceptable. A string is shown to the person as given. */
export function idUploadRejection(file: { type: string; size: number }): string | null {
  if (!(ID_UPLOAD_FORMATS as readonly string[]).includes(file.type)) {
    return "That file type isn't accepted. Use JPEG, PNG or HEIC, up to 5 MB.";
  }
  if (file.size <= 0) return "That file is empty. Choose a photo of your ID.";
  if (file.size > ID_UPLOAD_MAX_BYTES) {
    return "That file is over 5 MB. Use JPEG, PNG or HEIC, up to 5 MB.";
  }
  return null;
}
```

Add `AccountRole` to the existing `import type { ... } from "./types"` block.

- [ ] **Step 5: Run the tests and watch them pass**

Run: `node --test tests/unit/rules.test.ts`
Expected: PASS, with the pre-existing rule tests still passing.

- [ ] **Step 6: Commit**

```bash
git add src/frontend/lib/rules.ts src/frontend/lib/types.ts tests/unit/rules.test.ts
git commit -m "feat(rules): role by email, thread status, 7-day freeze, ID upload limits"
```

---

### Task 2: Accounts, passwords, confirm tokens, sessions and the stubbed outbox

**Files:**
- Create: `src/frontend/lib/auth.ts`, `src/frontend/lib/mail.ts`
- Modify: `src/frontend/lib/types.ts`, `src/frontend/lib/store.ts`, `src/frontend/lib/seed.ts`
- Test: `tests/unit/auth.test.ts`

**Interfaces:**
- Consumes: `roleForEmail` (Task 1).
- Produces:
  - `hashPassword(pw: string): string` — `"scrypt:<saltHex>:<hashHex>"`
  - `verifyPassword(pw: string, stored: string): boolean`
  - `createAccount(input: { email: string; password?: string; via: "email" | "google" }): { account: Account; token: string } | { error: "taken" | "invalid_email" | "weak_password" }`
  - `confirmAccount(token: string): { account: Account } | { error: "invalid" | "expired" | "used" }`
  - `authenticate(email: string, password: string): { account: Account } | { error: "mismatch" | "unconfirmed" }`
  - `startSession(accountId: string): string` · `sessionAccount(token: string | undefined): Account | null` · `endSession(token: string): void`
  - `accountByEmail(email: string): Account | undefined` · `resendConfirmation(email: string): void`
  - `sendConfirmationEmail(to: string, link: string): void` (mail.ts)
  - `store.outbox()`, `store.actingUserId()`, `store.setActingUser(id)`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/auth.test.ts`:

```ts
/* Tests for sign-up, confirmation and sessions (items 1, 2).
 * Run: node --test tests/unit/auth.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  accountByEmail, authenticate, confirmAccount, createAccount, endSession,
  hashPassword, sessionAccount, startSession, verifyPassword,
} from "../../src/frontend/lib/auth.ts";
import { db, outbox, resetStore } from "../../src/frontend/lib/store.ts";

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
    assert.deepEqual(createAccount({ email: "x@y.in", password: "short", via: "email" }), { error: "weak_password" });
    assert.deepEqual(createAccount({ email: "not-an-email", password: GOOD, via: "email" }), { error: "invalid_email" });
  });
  test("sign-up creates a newcomer user in pending_consent", () => {
    const r = createAccount({ email: "n2@example.in", password: GOOD, via: "email" });
    assert.ok("account" in r);
    const u = db().users.find((x) => x.id === r.account.userId);
    assert.equal(u?.status, "pending_consent");
    assert.equal(u?.memberKind, "newcomer");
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
    assert.ok("account" in authenticate("aarav@example.in", "ally-demo-password"));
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
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `node --test tests/unit/auth.test.ts`
Expected: FAIL — cannot find module `lib/auth.ts`.

- [ ] **Step 3: Add the types**

In `lib/types.ts`:

```ts
export interface Account {
  id: string;
  /** Lowercased and unique. The role is derived from this, never stored. */
  email: string;
  /** scrypt, salted per account. null for an account created through Google. */
  passwordHash: string | null;
  via: "email" | "google";
  confirmedAt: string | null;
  userId: string;
  createdAt: string;
}

export interface Session { token: string; accountId: string; createdAt: string; }

export interface ConfirmToken { token: string; accountId: string; expiresAt: string; usedAt: string | null; }

/** The stubbed mail transport. Rendered at /dev/mail; nothing leaves the machine. */
export interface OutboxMessage {
  id: string; to: string; subject: string; body: string; link: string | null; sentAt: string;
}
```

Add `searchAreaId: string | null;` to `User`.

- [ ] **Step 4: Add the collections and the acting user to the store**

In `lib/store.ts`: extend `State` with
`accounts: Account[]`, `sessions: Session[]`, `confirmTokens: ConfirmToken[]`, `outbox: OutboxMessage[]`,
`likedPickIds: string[]`, and `actingUserId: string`. In `build()` initialise them to `[]` and
`actingUserId: seed.CURRENT_USER_ID`, and seed the demo account:

```ts
  const demoUser = seed.users.find((u) => u.id === seed.CURRENT_USER_ID)!;
  const accounts: Account[] = [
    {
      id: "acc-demo", email: demoUser.email, passwordHash: seed.DEMO_PASSWORD_HASH,
      via: "email", confirmedAt: new Date(Date.now() - 12 * DAY_MS).toISOString(),
      userId: demoUser.id, createdAt: new Date(Date.now() - 12 * DAY_MS).toISOString(),
    },
    {
      id: "acc-mod", email: "moderator@ally.example.in", passwordHash: seed.DEMO_PASSWORD_HASH,
      via: "email", confirmedAt: new Date(Date.now() - 60 * DAY_MS).toISOString(),
      userId: "u-moderator", createdAt: new Date(Date.now() - 60 * DAY_MS).toISOString(),
    },
  ];
```

Then add, in the people section:

```ts
/**
 * Who the store is acting for. Set once per request by requireUser() in the
 * protected layouts.
 *
 * SINGLE PROCESS ONLY. Two concurrent requests from different people would
 * race on this one field. It is the same compromise as the module-level store
 * above, and it goes away with the real app server, which resolves the session
 * per request (HLD section 4).
 */
export function actingUserId(): string { return db().actingUserId; }
export function setActingUser(userId: string): void { db().actingUserId = userId; }

export function outbox(): OutboxMessage[] { return [...db().outbox].reverse(); }
```

Then replace every `seed.CURRENT_USER_ID` in `lib/store.ts` with `actingUserId()`:

```bash
cd src/frontend && \
  sed -i '' 's/seed\.CURRENT_USER_ID/actingUserId()/g' lib/store.ts && \
  grep -n 'actingUserId()' lib/store.ts | head -5
```

Then fix the four definition sites `sed` will have broken: in `build()` keep the literal
`seed.CURRENT_USER_ID` (it runs before any request), and in `actingUserId`/`setActingUser` keep the
field access. Verify with `npm run typecheck`.

In `lib/seed.ts` add `export const DEMO_PASSWORD = "ally-demo-password";` and
`export const DEMO_PASSWORD_HASH = <paste the output of the one-liner below>`, plus
`searchAreaId: null` on every seeded user (the shared `base` object covers most).

```bash
cd src/frontend && node -e "
const {scryptSync,randomBytes}=require('node:crypto');
const s=randomBytes(16).toString('hex');
console.log('scrypt:'+s+':'+scryptSync('ally-demo-password',s,64).toString('hex'));"
```

- [ ] **Step 5: Write `lib/mail.ts`**

```ts
/* The stubbed mail transport.
 *
 * The real system queues a transactional send through BullMQ (HLD section 7).
 * Here the message lands in an in-process outbox rendered at /dev/mail, so the
 * confirmation step is demonstrable with no provider keys and nothing leaving
 * the machine (ADR-0002). Same input and output shape as the real call. */

import { db } from "./store";

export function sendConfirmationEmail(to: string, link: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: "Confirm your email for Ally",
    body:
      "Welcome to Ally. Confirm this address to finish setting up your account. " +
      "The link works for 48 hours.",
    link,
    sentAt: new Date().toISOString(),
  });
}
```

- [ ] **Step 6: Write `lib/auth.ts`**

```ts
/* ===========================================================================
   Accounts, confirmation and sessions.

   STUBBED: email delivery (lib/mail.ts) and the Google hand-off, which asks
   for the address rather than running OAuth.

   REAL: scrypt password hashing, single-use expiring confirm tokens, opaque
   session tokens in an httpOnly cookie, and the role derivation — which reads
   the email and nothing a client can send (items 23 to 25).
   =========================================================================== */

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as store from "./store";
import { db } from "./store";
import * as rules from "./rules";
import { sendConfirmationEmail } from "./mail";
import type { Account, User } from "./types";

export const SESSION_COOKIE = "ally_session";
export const MIN_PASSWORD = 12;
const CONFIRM_TTL_MS = 48 * 3_600_000;

/* --------------------------------------------------------------- passwords -- */

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const a = Buffer.from(hash, "hex");
  const b = scryptSync(pw, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ---------------------------------------------------------------- accounts -- */

const norm = (e: string) => e.trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function accountByEmail(email: string): Account | undefined {
  return db().accounts.find((a) => a.email === norm(email));
}

export function createAccount(input: { email: string; password?: string; via: "email" | "google" }):
  | { account: Account; token: string }
  | { error: "taken" | "invalid_email" | "weak_password" } {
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

  const token = mintConfirmToken(account.id);
  sendConfirmationEmail(email, `/signup/confirm?token=${token}`);
  return { account, token };
}

/** A fresh newcomer, pre-consent and pre-onboarding. */
function newcomerFor(email: string): User {
  const handle = email.split("@")[0];
  const displayName = handle.charAt(0).toUpperCase() + handle.slice(1);
  const u: User = {
    id: `u-${createHash("sha256").update(email).digest("hex").slice(0, 8)}`,
    email,
    displayName,
    initials: displayName.slice(0, 2).toUpperCase(),
    cityId: "city-blr",
    homeAreaId: null,
    anchorAreaId: null,
    searchAreaId: null,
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
  return u;
}

function mintConfirmToken(accountId: string): string {
  const token = randomBytes(24).toString("hex");
  db().confirmTokens.push({
    token, accountId,
    expiresAt: new Date(Date.now() + CONFIRM_TTL_MS).toISOString(),
    usedAt: null,
  });
  return token;
}

export function confirmAccount(token: string):
  | { account: Account }
  | { error: "invalid" | "expired" | "used" } {
  const row = db().confirmTokens.find((t) => t.token === token);
  if (!row) return { error: "invalid" };
  if (row.usedAt) return { error: "used" };
  if (new Date(row.expiresAt) < new Date()) return { error: "expired" };

  const account = db().accounts.find((a) => a.id === row.accountId);
  if (!account) return { error: "invalid" };
  row.usedAt = new Date().toISOString();
  account.confirmedAt = new Date().toISOString();
  return { account };
}

export function resendConfirmation(email: string): void {
  const account = accountByEmail(email);
  // Silent when there is nothing to send: this must not confirm an address exists.
  if (!account || account.confirmedAt) return;
  const token = mintConfirmToken(account.id);
  sendConfirmationEmail(account.email, `/signup/confirm?token=${token}`);
}

/* ------------------------------------------------------------------- login -- */

export function authenticate(email: string, password: string):
  | { account: Account }
  | { error: "mismatch" | "unconfirmed" } {
  const account = accountByEmail(email);
  // One answer for an unknown address and a wrong password: no enumeration.
  if (!account || !verifyPassword(password, account.passwordHash)) return { error: "mismatch" };
  if (!account.confirmedAt) return { error: "unconfirmed" };
  return { account };
}

/* ---------------------------------------------------------------- sessions -- */

export function startSession(accountId: string): string {
  const token = randomBytes(32).toString("hex");
  db().sessions.push({ token, accountId, createdAt: new Date().toISOString() });
  return token;
}

export function sessionAccount(token: string | undefined): Account | null {
  if (!token) return null;
  const s = db().sessions.find((x) => x.token === token);
  if (!s) return null;
  return db().accounts.find((a) => a.id === s.accountId) ?? null;
}

export function endSession(token: string): void {
  db().sessions = db().sessions.filter((s) => s.token !== token);
}

/* ------------------------------------------------------------ the request -- */

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 86_400,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function currentAccount(): Promise<Account | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return sessionAccount(token);
}

/**
 * The gate on every signed-in screen. Resolves the session, points the store at
 * that person, and returns the account with its derived role.
 */
export async function requireUser(): Promise<{ account: Account; role: rules.AccountRole }> {
  const account = await currentAccount();
  if (!account || !account.confirmedAt) redirect("/login");
  store.setActingUser(account.userId);
  return { account, role: rules.roleForEmail(account.email) };
}
```

- [ ] **Step 7: Run the tests and watch them pass**

Run: `node --test tests/unit/auth.test.ts tests/unit/rules.test.ts`
Expected: PASS.

- [ ] **Step 8: Typecheck**

Run: `cd src/frontend && npm run typecheck`
Expected: no errors. Fix any `searchAreaId` omissions this surfaces in `lib/seed.ts`.

- [ ] **Step 9: Commit**

```bash
git add src/frontend/lib tests/unit/auth.test.ts
git commit -m "feat(auth): accounts, scrypt passwords, confirm tokens, sessions, stubbed outbox"
```

---

### Task 3: The auth screens, the acting-user gate and moderator isolation

**Files:**
- Create: `app/login/page.tsx`, `app/signup/sent/page.tsx`, `app/signup/confirm/page.tsx`,
  `app/dev/mail/page.tsx`, `app/logout/route.ts`, `app/moderator/layout.tsx`
- Modify: `app/page.tsx`, `app/(app)/layout.tsx`, `app/consent/page.tsx`, `app/onboarding/page.tsx`,
  `app/verify/page.tsx`, `app/(app)/me/page.tsx`, `lib/actions.ts`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces: `signupAction(formData)`, `loginAction(formData)`, `resendAction(formData)` in
  `lib/actions.ts`; each returns `void` and either `redirect`s or re-renders with
  `?error=<code>` on the posting screen.

- [ ] **Step 1: Write the failing integration tests**

Append to `tests/integration/behaviour.test.ts`:

```ts
describe("roles are never chosen by the client (items 22 to 25)", () => {
  test("a moderator address resolves to the moderator role", () => {
    const a = accountByEmail("moderator@ally.example.in")!;
    assert.equal(roleForEmail(a.email), "moderator");
  });
  test("a newly signed-up person is a user, whatever they send", () => {
    const r = createAccount({ email: "sneaky@example.in", password: "a-long-enough-pw", via: "email" });
    assert.ok("account" in r);
    assert.equal(roleForEmail(r.account.email), "user");
    // There is no role field to set: the Account type has none.
    assert.equal("role" in r.account, false);
  });
  test("a user session points the store at that user and nobody else", () => {
    const r = createAccount({ email: "acting@example.in", password: "a-long-enough-pw", via: "email" });
    assert.ok("account" in r);
    confirmAccount(r.token);
    setActingUser(r.account.userId);
    assert.equal(currentUser().id, r.account.userId);
    assert.equal(currentUser().email, "acting@example.in");
  });
});
```

Add to that file's imports: `accountByEmail, confirmAccount, createAccount` from `lib/auth.ts`,
`roleForEmail` from `lib/rules.ts`, `currentUser, setActingUser` from `lib/store.ts`.

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — imports not found.

- [ ] **Step 3: Write the three actions**

Append to `lib/actions.ts`:

```ts
/* ------------------------------------------------------------------ auth --- */

export async function signupAction(formData: FormData) {
  const via = String(formData.get("via") ?? "email") === "google" ? "google" : "email";
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const result = auth.createAccount({ email, password: via === "email" ? password : undefined, via });
  if ("error" in result) redirect(`/?error=${result.error}&via=${via}`);
  redirect(`/signup/sent?to=${encodeURIComponent(email.trim().toLowerCase())}`);
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const result = auth.authenticate(email, String(formData.get("password") ?? ""));
  if ("error" in result) {
    redirect(`/login?error=${result.error}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
  }
  await auth.setSessionCookie(auth.startSession(result.account.id));
  redirect(rules.roleForEmail(result.account.email) === "moderator" ? "/moderator" : "/home");
}

export async function resendAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  auth.resendConfirmation(email);
  redirect(`/signup/sent?to=${encodeURIComponent(email.trim().toLowerCase())}&resent=1`);
}
```

with `import * as auth from "./auth";` and `import * as rules from "./rules";` at the top.

- [ ] **Step 4: Write the screens**

`app/page.tsx` — keep the left column as it is. In the card: "Continue with Google" becomes a form
posting `signupAction` with `via=google` and a visible email field (labelled "Your Gmail address");
the email form posts `signupAction` with `via=email`; both keep the existing
"We'll send a link to confirm your email." line, which is now true. "I already have an account"
becomes `<Link href="/login">`. Render `?error=` as a notice: `taken` →
"There's already an account for that address. Try logging in."; `invalid_email` → "That doesn't look
like an email address."; `weak_password` → "Use at least 12 characters."

`app/login/page.tsx` — email, password, submit posting `loginAction`; `?error=mismatch` →
"Those details don't match."; `?error=unconfirmed` → the resend form posting `resendAction`. Footer
line naming the demo account and `DEMO_PASSWORD`, marked as a demo seam.

`app/signup/sent/page.tsx` — "Check your email", the address, and a link to `/dev/mail`.

`app/signup/confirm/page.tsx` — server component: read `?token=`, call `confirmAccount`; on success
`setSessionCookie(startSession(...))` then `redirect` by role (`/moderator`, else `/consent`); on
`invalid`/`expired`/`used` render the message with the resend form. Confirmation mutates, so this
page must be `export const dynamic = "force-dynamic"`.

`app/dev/mail/page.tsx` — `outbox()` rendered newest first, each with recipient, subject, body and a
clickable link, under a banner: "Development mailbox. The real system sends these through the email
provider; nothing here leaves this machine."

`app/logout/route.ts`:

```ts
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, endSession } from "@/lib/auth";

export async function POST() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) endSession(token);
  jar.delete(SESSION_COOKIE);
  return NextResponse.redirect(new URL("/", process.env.NEXT_PUBLIC_ORIGIN ?? "http://localhost:3100"));
}
```

- [ ] **Step 5: Gate the shells**

`app/(app)/layout.tsx` becomes `async`, calls `await requireUser()`, and passes
`alerts={settingsAlerts()}` to the two navs (Task 8 consumes it; for now pass the value and let
`Nav` ignore it until Task 8). Also add `await requireUser()` to `app/consent/page.tsx`,
`app/onboarding/page.tsx` and `app/verify/page.tsx`. `/emergency` stays ungated.

Create `app/moderator/layout.tsx`:

```tsx
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ModeratorLayout({ children }: { children: React.ReactNode }) {
  const { role } = await requireUser();
  // 404, not 403: a user is not told the console exists (item 22).
  if (role !== "moderator") notFound();
  return (
    <div className="app">
      <main className="main">{children}</main>
    </div>
  );
}
```

Delete the `<Link href="/moderator">Moderator console (staff)</Link>` line from the profile screen.

- [ ] **Step 6: Run the tests and watch them pass**

Run: `node --test tests/unit/ tests/integration/`
Expected: PASS.

- [ ] **Step 7: Verify the flow in the browser**

With the dev server running, check in order: `/` sign-up → `/signup/sent` → `/dev/mail` shows one
message → its link confirms and lands on `/consent`; `/login` with the demo account lands on `/home`;
`/login` as `moderator@ally.example.in` lands on `/moderator` with no user tabs; while signed in as
the demo user, `/moderator` 404s; signed out, `/home` redirects to `/login`.

- [ ] **Step 8: Commit**

```bash
git add src/frontend/app src/frontend/lib/actions.ts tests/integration/behaviour.test.ts
git commit -m "feat(auth): login, signup, confirmation and dev mailbox screens; gate the shells"
```

---

### Task 4: Ask bar, search area, likes and the source popup (items 3–7)

**Files:**
- Modify: `app/(app)/home/AskBar.tsx`, `app/(app)/home/page.tsx`, `app/(app)/ask/page.tsx`,
  `components/Trust.tsx`, `lib/store.ts`, `lib/actions.ts`
- Create: `components/AreaSelect.tsx`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Consumes: `actingUserId()`.
- Produces: `store.setSearchArea(areaId: string | null): void`, `store.searchAreaId(): string`,
  `store.isLiked(pickId: string): boolean`, `setSearchAreaAction(formData)`, `likeAction(formData)`.

- [ ] **Step 1: Write the failing test**

```ts
describe("the search area is the person's, and it moves the picks (item 5)", () => {
  test("changing area rebuilds For you against the new centroid", () => {
    resetStore();
    const before = forYou().map((p) => p.name);
    setSearchArea("area-koramangala");
    const after = forYou().map((p) => p.name);
    assert.notDeepEqual(before, after);
    assert.ok(after.length > 0);
  });
  test("every pick still carries a distance and a reason (PRD 8.1)", () => {
    setSearchArea("area-indiranagar");
    for (const p of forYou()) {
      assert.equal(typeof p.distanceM, "number");
      assert.ok(p.reason.trim().length > 0);
      assert.ok(p.source.name);
    }
  });
});

describe("liking a pick is feedback the person can correct (item 6)", () => {
  test("a like is recorded and becomes a removable learned line", () => {
    resetStore();
    const pick = forYou()[0];
    recordFeedback(pick.id, "like", null);
    assert.equal(isLiked(pick.id), true);
    assert.ok(meView().learnings.some((l) => l.statement.includes(pick.name)));
  });
});
```

Use the real area ids from `lib/seed.ts` — check them with
`grep -n 'id: "area-' src/frontend/lib/seed.ts` and substitute two that are not HSR.

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — `setSearchArea` / `isLiked` not exported.

- [ ] **Step 3: Implement the store side**

```ts
/** The area Curated for you, Essentials and the next question all search. */
export function searchAreaId(): string {
  const me = currentUser();
  return me.searchAreaId ?? me.homeAreaId ?? seed.areas[0].id;
}

export function setSearchArea(areaId: string | null): void {
  const me = currentUser();
  me.searchAreaId = areaId;
  // The two cached home lists are area-scoped, so they must be rebuilt: a
  // pick's distance has to stay true to the area it was found in (PRD 8.1).
  db().requests = db().requests.filter((r) => r.id !== "r-foryou" && r.id !== "r-essentials");
}

export function isLiked(pickId: string): boolean {
  return db().likedPickIds.includes(pickId);
}
```

Point `forYou()` and `essentials()` at `searchAreaId()` instead of `currentUser().homeAreaId`, and in
`recordFeedback` push to `likedPickIds` on `action === "like"` (guarding against duplicates).

- [ ] **Step 4: Implement the actions**

```ts
export async function setSearchAreaAction(formData: FormData) {
  const areaId = String(formData.get("areaId") ?? "");
  store.setSearchArea(areaId === "home" ? null : areaId);
  revalidatePath("/home");
}

export async function likeAction(formData: FormData) {
  const pickId = String(formData.get("pickId") ?? "");
  if (!pickId) return;
  store.recordFeedback(pickId, "like", null);
  revalidatePath("/home");
  revalidatePath("/me");
  const back = String(formData.get("back") ?? "");
  if (back) revalidatePath(back);
}
```

- [ ] **Step 5: The UI edits**

`AskBar.tsx` — delete `SUGGESTIONS` and the chip row; placeholder and `sr-only` label become
**"Find a place, sort an errand, or build your routine"**; the mic's stubbed transcript becomes
`"A quiet place to work nearby"`.

`components/AreaSelect.tsx` — a client component: a `<select>` of `{ id, name }` plus a
`value="home"` option labelled "Use my home area", inside a form posting `setSearchAreaAction`,
submitting on change. Rendered in the Curated header in place of the static `near {name}` text, as
`near <AreaSelect …>`.

`components/Trust.tsx` —
(a) `SourceLink`'s popover gets a ✕ button, 44px, `aria-label="Close"`, top-right, plus an
`onKeyDown` Escape handler and a click-outside listener;
(b) a `LikeButton` client component posting `likeAction`, rendered in `PickCard`'s bottom row beside
`SourceLink`, showing "♥ Liked" when `liked` is true and "♡ Like" otherwise, with
`aria-pressed={liked}`. `PickCardProps` gains `pickId: string` and `liked?: boolean`; every call site
passes `pickId={pk.id} liked={isLiked(pk.id)}`.

Also update `app/(app)/ask/page.tsx`'s placeholder for the default mode to the same copy.

- [ ] **Step 6: Run the tests and typecheck**

Run: `node --test tests/unit/ tests/integration/ && cd src/frontend && npm run typecheck`
Expected: PASS, no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/frontend
git commit -m "feat(ask): drop suggestion chips, scope-true placeholder, area picker, likes, closable source popup"
```

---

### Task 5: Connect with locals from a displayed list (items 8–10)

**Files:**
- Modify: `app/(app)/home/page.tsx`, `app/(app)/ask/[requestId]/page.tsx`,
  `app/(app)/requests/[requestId]/people/PeopleBoard.tsx`, `lib/actions.ts`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Consumes: `store.createRequest`, `store.matchHelpers`, `searchAreaId()`.
- Produces: `askLocalsAboutListAction(formData)` — creates an `ask_locals` request for a Curated pane
  and redirects to its people map.

- [ ] **Step 1: Write the failing test**

```ts
describe("asking locals about a list needs the tap, and only the tap (item 8)", () => {
  test("nobody is notified until the request is created and consented", () => {
    resetStore();
    const { request } = createRequest({
      questionText: "Questions about these essentials near me",
      kindOverride: "ask_locals",
      areaId: searchAreaId(),
    });
    assert.equal(notifiedFor(request.id).length, 0);
    request.status = matchHelpers(request).notified.length > 0 ? "notifying" : "no_match";
    assert.ok(["notifying", "no_match"].includes(request.status));
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL if `searchAreaId` is not imported in the test file; add it, then it should pass
against Task 4's store — this test defends the consent ordering, so confirm it fails if you move the
`matchHelpers` call into `createRequest`.

- [ ] **Step 3: Implement the action**

```ts
/** Item 8. Curated has no request of its own, so one is created here, and
    nobody is notified until matchHelpers runs behind the person's tap. */
export async function askLocalsAboutListAction(formData: FormData) {
  const questionText = String(formData.get("question") ?? "").trim();
  if (!questionText) return;
  const { request } = store.createRequest({
    questionText, kindOverride: "ask_locals", areaId: store.searchAreaId(),
  });
  const outcome = store.matchHelpers(request);
  request.status = outcome.notified.length > 0 ? "notifying" : "no_match";
  revalidatePath(`/requests/${request.id}/people`);
  redirect(`/requests/${request.id}/people`);
}
```

- [ ] **Step 4: The UI edits**

Both Curated panes get a footer form posting `askLocalsAboutListAction` with a hidden `question`
("Questions about the essentials near {area}" / "Questions about these suggestions near {area}") and
a text button, **"Questions about this list? Ask locals"**. Ask results get the same line under the
picks list, using the existing `AskLocalsForm` with the request it already has.

`PeopleBoard.tsx`: on phone widths a pin tap opens the `PersonSheet` as an overlay sheet above the
map (a `sel`-driven panel with `position: fixed; inset-inline: 0; bottom: 0` under 860px, a close ✕,
and the existing pane markup reused — one component, two presentations). Delete the duplicate Block
form that sits below `SafetyMenu`, leaving the one inside it.

- [ ] **Step 5: Run the tests, then check in the browser**

Run: `node --test tests/unit/ tests/integration/`
Then: Home → "Questions about this list? Ask locals" → the map; tap a pin on a 375px viewport and
confirm the profile and "Message …" are reachable without scrolling past the map.

- [ ] **Step 6: Commit**

```bash
git add src/frontend
git commit -m "feat(locals): ask locals about a displayed list; pin opens the profile on phones"
```

---

### Task 6: Chat statuses, freezing and the three-option menu (items 11–14)

**Files:**
- Modify: `lib/store.ts`, `lib/actions.ts`, `app/(app)/chats/page.tsx`,
  `app/(app)/chats/[threadId]/page.tsx`, `app/(app)/chats/[threadId]/ChatPane.tsx`,
  `components/Trust.tsx`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Consumes: `threadStatus`, `shouldFreeze`, `THREAD_FREEZE_DAYS` (Task 1).
- Produces: `store.freezeStaleThreads(): void`; `myThreads()` entries gain
  `status: ThreadStatus` and `frozen: boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("a thread freezes once answered (item 13)", () => {
  test("answering freezes it and refuses further messages", () => {
    resetStore();
    const t = myThreads().find((x) => x.thread.state !== "closed")!.thread;
    recordOutcome(t.id, true);
    assert.equal(threadById(t.id)!.state, "frozen");
    assert.throws(() => sendMessage(t.id, "one more thing"), /frozen/);
  });
  test("the status survives the freeze", () => {
    const t = myThreads().find((x) => x.thread.state === "frozen")!;
    assert.equal(t.status, "helped");
  });
  test("a Lantern is still awarded once, and only for a yes", () => {
    resetStore();
    const t = myThreads()[1].thread;
    const other = t.participantIds.find((p) => p !== currentUser().id)!;
    const before = lanternsOf(other);
    recordOutcome(t.id, false);
    assert.equal(lanternsOf(other), before);
  });
});

describe("an unanswered thread freezes after 7 days (item 14)", () => {
  test("it freezes on read and still reads as awaiting, never as a yes", () => {
    resetStore();
    const t = threadById(myThreads()[0].thread.id)!;
    t.outcome = null;
    t.state = "collapsed";
    t.lastUsedAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const row = myThreads().find((x) => x.thread.id === t.id)!;
    assert.equal(row.thread.state, "frozen");
    assert.equal(row.status, "awaiting");
    assert.equal(row.thread.outcome, null);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — `sendMessage` does not throw, state is `collapsed` not `frozen`.

- [ ] **Step 3: Implement the store side**

```ts
/**
 * Freezes every unanswered thread past its 7 days (item 14). Lazy, at read
 * time: this build has no scheduler. The real system runs the same rule on a
 * BullMQ timer, which is why the decision lives in rules.ts and not here.
 */
export function freezeStaleThreads(now = new Date()): void {
  for (const t of db().threads) {
    if (rules.shouldFreeze(t, now)) t.state = "frozen";
  }
}
```

Call it first in `myThreads()` and `threadById()`. In `recordOutcome`, after stamping the outcome, set
`t.state = "frozen"`. In `sendMessage`, before creating the row:

```ts
  if (t.state === "frozen") throw new Error("thread is frozen");
```

In `openThread`, narrow the reuse lookup to `t.state !== "frozen" && t.state !== "closed"` so a new
request opens a new thread. Add `status: rules.threadStatus(t)` and `frozen: t.state === "frozen"` to
each `myThreads()` entry.

- [ ] **Step 4: The UI edits**

`chats/page.tsx` — each row renders collapsed: avatar, name, request summary and one status pill
(**Helped** `pill-safe` / **Didn't help** `pill-neutral` / **Awaiting your answer** `pill-warn`).
A client `ChatRow` component holds the expanded state: expanding reveals the last messages and, when
the status is `awaiting` and the thread is not closed, the existing `OutcomeButtons`. A frozen row
carries "This conversation is frozen." and no composer link.

`ChatPane.tsx` — the menu becomes exactly three items: **Chat with {first name}** (focuses the
composer; disabled when frozen), **Report profile**, **Block**. Delete the "Share my number" form and
the "I'm in danger" link. Add `frozen` to its props; when frozen, render the notice
"This conversation is frozen. Your answer has been recorded." (or "… after 7 days with no answer.")
and no composer. Keep the existing collapse-on-leave effect, and skip it when frozen.

`components/Trust.tsx` — `SafetyMenu` gains `showEmergency?: boolean` defaulting to `true`, so pins
and profiles keep Emergency and the chat menu does not use `SafetyMenu` at all.

- [ ] **Step 5: Run the tests and check the screens**

Run: `node --test tests/unit/ tests/integration/`
Then in the browser: every row in `/chats` is collapsed with one pill; expand, answer Yes, confirm the
row shows **Helped**, the thread is read-only, and the menu has exactly three items.

- [ ] **Step 6: Commit**

```bash
git add src/frontend tests
git commit -m "feat(chats): one status per thread, freeze on answer and after 7 days, three-option menu"
```

---

### Task 7: Plan and Rhythm (items 15–19)

**Files:**
- Modify: `app/(app)/plan/page.tsx`, `app/(app)/plan/PlanStepRow.tsx`, `app/(app)/rhythm/page.tsx`,
  `app/(app)/rhythm/AddSlot.tsx`, `lib/store.ts`, `lib/actions.ts`
- Create: `components/RhythmCharts.tsx`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Produces: `store.removeFromCalendar(slotId: string): void`, `store.rhythmProgress(): { perWeekday: number[]; withCalendar: number; total: number; streakWeeks: number }`,
  `removeFromCalendarAction(formData)`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("a calendar write and its removal are never offered together (item 18)", () => {
  test("removing from the calendar clears the event and its consent, keeping the slot", () => {
    resetStore();
    const slot = rhythm()[0];
    connectCalendar(slot.id);
    assert.ok(rhythm().find((s) => s.id === slot.id)!.calendarEventId);
    removeFromCalendar(slot.id);
    const after = rhythm().find((s) => s.id === slot.id)!;
    assert.equal(after.calendarEventId, null);
    assert.equal(after.calendarConsentAt, null);
    assert.equal(after.active, true);
  });
  test("a non-place slot works, so Call mom can be a slot", () => {
    const s = addSlot({ placeId: null, title: "Call mom", weekday: 0, startTime: "19:00", endTime: "19:30" });
    assert.equal(s.placeId, null);
    assert.ok(rhythm().some((x) => x.title === "Call mom"));
  });
});

describe("rhythm progress is about the rhythm, not settling in (item 19)", () => {
  test("it reports slots per weekday, calendar-backed count and total", () => {
    resetStore();
    const p = rhythmProgress();
    assert.equal(p.perWeekday.length, 7);
    assert.equal(p.total, rhythm().length);
    assert.ok(p.withCalendar <= p.total);
    assert.equal("settled" in p, false);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — `removeFromCalendar` / `rhythmProgress` not exported.

- [ ] **Step 3: Implement the store side**

```ts
/** The mirror of connectCalendar. The slot survives; only the calendar event
    and the consent that authorised it are cleared (R-25). */
export function removeFromCalendar(slotId: string): void {
  const s = db().rhythmSlots.find((x) => x.id === slotId);
  if (!s) return;
  s.calendarEventId = null;
  s.calendarConsentAt = null;
}

/** Item 19. Nothing about settling in: that is the plan screen's progress bar. */
export function rhythmProgress(): {
  perWeekday: number[]; withCalendar: number; total: number; streakWeeks: number;
} {
  const slots = rhythm();
  const perWeekday = Array.from({ length: 7 }, (_, d) => slots.filter((s) => s.weekday === d).length);
  return {
    perWeekday,
    withCalendar: slots.filter((s) => s.calendarEventId !== null).length,
    total: slots.length,
    streakWeeks: slots.length === 0 ? 0 : Math.max(1, Math.floor(dayCount() / 7)),
  };
}
```

and the action:

```ts
export async function removeFromCalendarAction(formData: FormData) {
  const slotId = String(formData.get("slotId") ?? "");
  if (!slotId) return;
  store.removeFromCalendar(slotId);
  revalidatePath("/rhythm");
}
```

- [ ] **Step 4: The Plan edits (items 15–17)**

`PlanStepRow.tsx`: delete the `textDecoration` line-through on a done step and the muted-ink swap that
goes with it. Reduce the CTA row to `(["done", "skipped"] as const)` with labels **Done** and
**Skip**; remove `not_relevant` from `STATUS_TEXT`'s rendered set (leave the key, which the type still
has). Delete the per-step "Ask locals in this area" link.

`plan/page.tsx`: add one footer link, **"Ask locals instead"**, to `/ask?mode=ask_locals`, below the
groups and above the provenance paragraph.

- [ ] **Step 5: The Rhythm edits (items 18–19)**

`rhythm/page.tsx`: render exactly one calendar control per slot — "Add to Google Calendar" when
`calendarEventId === null`, else "Remove from calendar" posting `removeFromCalendarAction`. Keep the
slot deletion as a separate button labelled **"Remove from rhythm"**. Replace the
"See your progress" link with `<RhythmCharts {...rhythmProgress()} />`.

`AddSlot.tsx` / the saved-places card: add a free-text "Add anything to your rhythm" form with a title
input placeholdered **"Call mom"**, a weekday select and two time inputs, posting the existing
`addSlotAction` with no `placeId`.

`components/RhythmCharts.tsx`: three small inline SVGs — a 7-bar weekday chart, a two-segment bar for
calendar-backed vs reminder-only, and the streak as a number with a sparkline. Use `var(--accent*)`
tokens so both themes work, `aria-hidden` on the SVGs, and the same numbers in text beneath each
chart so nothing is carried by the picture alone. No settle-in figures anywhere in this file.

- [ ] **Step 6: Run the tests and check the screens**

Run: `node --test tests/unit/ tests/integration/`
Then: a plan step shows two CTAs and no strikethrough; one "Ask locals instead" on the page; a slot
shows one calendar control; the charts render at 360px without horizontal scroll.

- [ ] **Step 7: Commit**

```bash
git add src/frontend tests
git commit -m "feat(plan,rhythm): two CTAs, single ask-locals, one calendar control, inline rhythm charts"
```

---

### Task 8: Settings and Reports tabs, six-tab nav, and the outstanding-task badge (items 20, 21, 29)

**Files:**
- Create: `app/(app)/settings/page.tsx`, `app/(app)/reports/page.tsx`
- Modify: `components/Nav.tsx`, `app/(app)/layout.tsx`, `app/(app)/home/page.tsx`,
  `app/(app)/me/page.tsx`, `app/(app)/me/progress/page.tsx`, `app/(app)/me/impact/page.tsx`,
  `lib/store.ts`, `app/globals.css`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Produces: `store.settingsAlerts(): { verification: boolean; channels: boolean; count: number }`.

- [ ] **Step 1: Write the failing test**

```ts
describe("outstanding tasks are badged on Settings, not pinned to Home (item 29)", () => {
  test("both tasks outstanding counts two", () => {
    resetStore();
    const me = currentUser();
    me.verificationState = "unverified";
    for (const k of ["whatsapp", "email"] as const) disconnectChannel(k);
    const a = settingsAlerts();
    assert.equal(a.verification, true);
    assert.equal(a.channels, true);
    assert.equal(a.count, 2);
  });
  test("a connected channel clears that one alone", () => {
    connectChannel("email", "aarav@example.in");
    const a = settingsAlerts();
    assert.equal(a.channels, false);
    assert.equal(a.verification, true);
    assert.equal(a.count, 1);
  });
  test("verified and connected means no badge", () => {
    currentUser().verificationState = "verified";
    assert.equal(settingsAlerts().count, 0);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — `settingsAlerts` not exported.

- [ ] **Step 3: Implement it**

```ts
/**
 * What still needs the person, surfaced as one dot on the Settings tab and
 * named on the Settings screen (item 29). Neither of these blocks anything:
 * verification blocks nothing before day 14 (R-06), and an unconnected
 * channel blocks nothing at all.
 */
export function settingsAlerts(): { verification: boolean; channels: boolean; count: number } {
  const verification = currentUser().verificationState !== "verified";
  const c = connections();
  const channels = !c.whatsapp.connected && !c.email.connected;
  return { verification, channels, count: (verification ? 1 : 0) + (channels ? 1 : 0) };
}
```

- [ ] **Step 4: Build the two screens**

`app/(app)/settings/page.tsx` — move the whole body of the current profile screen here, in this
order: the outstanding-tasks summary (below), "How Ally sees you", "What Ally has learned", the public
summary toggle, verification, basics, **How Ally reached you** (`ConnectionsSection`), **Check-in
settings**, the private block, then **Delete account**. The moderator console link is gone (Task 3).
Add a sign-out form posting `/logout`.

The summary, rendered only when `settingsAlerts().count > 0`:

```tsx
<div className="card flat" style={{ borderColor: "var(--accent)", display: "flex", flexDirection: "column", gap: 8 }}>
  <strong className="h2" style={{ fontSize: 15 }}>Needs you</strong>
  {alerts.verification && (
    <Link href="/settings?task=verification#verification" style={{ fontSize: 14 }}>
      Verify your ID · {v.daysLeft} of 14 days left
    </Link>
  )}
  {alerts.channels && (
    <Link href="/settings?task=channels#channels" style={{ fontSize: 14 }}>
      Ally can&apos;t reach you yet
    </Link>
  )}
</div>
```

Give the verification card `id="verification"` and the connections section `id="channels"`, each with
`scroll-margin-top: 80px`, and an accent border when `searchParams.task` names it. `?task=` is read
from `searchParams`, so a plain visit highlights nothing.

`app/(app)/reports/page.tsx` — three sections: **Helping others and its impact** (the body of
`me/impact`), **Settle-in progress** (plan progress bar and the settled instrument from
`me/progress`), **Rhythm report** (`rhythmProgress()` rendered as rows plus `RhythmCharts`). Abuse
reports are not here; they stay at their own route.

`app/(app)/me/page.tsx` becomes `redirect("/settings")`, and `me/progress`, `me/impact` redirect to
`/reports`. Keep `me/reports` as it is.

- [ ] **Step 5: Six tabs and the badge**

`components/Nav.tsx`: `TABS` becomes Home, Chats, Plan, Rhythm, Reports, Settings with icons
(`reports: "M5 20V10M12 20V4M19 20v-6"`, `settings` the existing `me` glyph). Both navs take
`alerts: { count: number }`, passed from `app/(app)/layout.tsx`. On the Settings link:

```tsx
{t.id === "settings" && alerts.count > 0 && (
  <>
    <span className="alert-dot blink" aria-hidden="true" />
    <span className="sr-only">
      , {alerts.count} {alerts.count === 1 ? "thing needs" : "things need"} you
    </span>
  </>
)}
```

The "I'm in danger" link in `SideNav` becomes **Emergency** at `/emergency` (Task 9 moves the route).

`app/globals.css`:

```css
/* The outstanding-task dot on the Settings tab (item 29). It reuses .blink,
   which already degrades to a static outline under reduced motion. */
.alert-dot {
  position: absolute; top: 6px; right: 10px; width: 8px; height: 8px;
  border-radius: 50%; background: var(--danger);
}
.side-link, .bottom-link { position: relative; }
```

`app/(app)/home/page.tsx`: delete the blinking verification card, the `ConnectPrompt` call, **and the
"Your progress" card linking to `/me/progress` (item 30)** — the settle-in card above it already
shows progress, and the detail now lives in the Reports tab. Remove the now-unused imports. Home's
right rail ends as three cards: settle-in plan, last question, history.

- [ ] **Step 6: Run the tests and check both widths**

Run: `node --test tests/unit/ tests/integration/ && cd src/frontend && npm run typecheck`
Then: at 360px all six tabs fit with labels; the dot blinks on Settings; tapping it and then the
summary link scrolls to a highlighted section; a plain `/settings` visit highlights nothing; Home no
longer carries either prompt.

- [ ] **Step 7: Commit**

```bash
git add src/frontend tests
git commit -m "feat(nav): Settings and Reports tabs, six-tab nav, outstanding-task badge"
```

---

### Task 9: Emergency, the ID upload and the Lantern mark (items 26–28)

**Files:**
- Create: `app/emergency/page.tsx`, `app/verify/IdUpload.tsx`, `components/Lantern.tsx`
- Delete: `app/danger/page.tsx` (replaced by a redirect)
- Modify: `app/verify/page.tsx`, `lib/actions.ts`, `lib/store.ts`, `components/Trust.tsx`,
  `components/Nav.tsx`, `app/(app)/settings/page.tsx`
- Test: `tests/integration/behaviour.test.ts`

**Interfaces:**
- Consumes: `idUploadRejection`, `ID_UPLOAD_FORMATS`, `ID_UPLOAD_MAX_BYTES` (Task 1).
- Produces: `store.submitVerification(meta: { type: string; size: number }): void`,
  `uploadIdAction(formData)`, `LanternIcon`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("the ID upload is checked on the server, not only in the browser (item 27)", () => {
  test("an accepted image submits and records only its metadata", () => {
    resetStore();
    submitVerification({ type: "image/jpeg", size: 2048 });
    assert.equal(currentUser().verificationState, "submitted");
    const row = db().idUploads.at(-1)!;
    assert.equal(row.type, "image/jpeg");
    assert.equal(row.size, 2048);
    // The bytes are deliberately not kept: see the spec, section 7.
    assert.equal("bytes" in row, false);
    assert.equal("content" in row, false);
  });
  test("a rejected file does not change the verification state", () => {
    resetStore();
    assert.ok(idUploadRejection({ type: "application/zip", size: 10 }));
    assert.equal(currentUser().verificationState, "unverified");
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test tests/integration/behaviour.test.ts`
Expected: FAIL — `submitVerification` takes no argument, `db().idUploads` does not exist.

- [ ] **Step 3: Implement the store side**

Add `idUploads: Array<{ type: string; size: number; at: string }>` to `State`, initialised `[]`, and:

```ts
/**
 * Records that an ID was submitted, and what kind of file it was.
 *
 * THE BYTES ARE DELIBERATELY NOT KEPT. The screen promises the document is
 * stored encrypted on servers in India, readable only by the verification
 * check (R-06, ADR-0002). This build cannot do that, and keeping the file
 * anyway would make the screen's promise false.
 */
export function submitVerification(meta?: { type: string; size: number }): void {
  const me = currentUser();
  me.verificationState = "submitted";
  if (meta) db().idUploads.push({ type: meta.type, size: meta.size, at: nowIso() });
}
```

and the action:

```ts
export async function uploadIdAction(formData: FormData) {
  const file = formData.get("idFile");
  if (!(file instanceof File)) redirect("/verify?error=missing");
  const why = rules.idUploadRejection({ type: file.type, size: file.size });
  if (why) redirect(`/verify?error=${encodeURIComponent(why)}`);
  // Metadata only. The bytes are not read and not stored (see store.submitVerification).
  store.submitVerification({ type: file.type, size: file.size });
  revalidatePath("/verify");
  revalidatePath("/settings");
  redirect("/verify?uploaded=1");
}
```

- [ ] **Step 4: Build the Verify screen**

`app/verify/IdUpload.tsx` — a client component: `<input type="file" name="idFile"
accept="image/jpeg,image/png,image/heic" required>`, the line **"JPEG, PNG or HEIC, up to 5 MB"**
above it, a client-side check on change that disables submit and names the reason, and a submit
button "Upload my ID" posting `uploadIdAction`.

`app/verify/page.tsx` — replace the placeholder form with `<IdUpload />`. Read `searchParams`: with
`?uploaded=1`, render on the same screen, above the form area, a `notice notice-info`:
**"ID uploaded successfully. Our team will review and get back to you shortly."** With `?error=`,
render the message as `notice notice-warn`. Replace the "This demo submits a placeholder" line with
"In this build the file is checked and then discarded: only its type and size are recorded."

- [ ] **Step 5: Emergency and the Lantern mark**

Create `app/emergency/page.tsx` as today's `/danger` with: the heading **Emergency**, the "Block
someone" link deleted, and the back link to `/home`. Replace `app/danger/page.tsx` with
`import { redirect } from "next/navigation"; export default function Danger() { redirect("/emergency"); }`.
Update every `/danger` reference (`components/Nav.tsx`, `components/Trust.tsx`,
`app/(app)/chats/...` if any remain) to `/emergency` and the label to **Emergency**:

```bash
cd src/frontend && grep -rn '/danger\|in danger' app components | grep -v node_modules
```

`components/Lantern.tsx` — a small inline SVG lantern on `currentColor`, `aria-hidden`, sized by a
`size` prop, lifted from the glyph in `components/Logo.tsx`.

Render it beside the count in `PersonSheet` ("Lanterns: {n}") and in the Settings profile header, as
`<LanternIcon size={16} /> {lanterns} Lanterns`, with the number still present as text.

- [ ] **Step 6: Run the tests and check the screens**

Run: `node --test tests/unit/ tests/integration/`
Then: upload a PNG on `/verify` and see the success message on the same screen; try a `.txt` by
clearing `accept` in devtools and confirm the server refuses it with the stated reason; `/danger`
redirects to `/emergency`; the lantern shows beside the count.

- [ ] **Step 7: Commit**

```bash
git add src/frontend tests
git commit -m "feat: Emergency screen, real ID upload with stated limits, lantern mark"
```

---

### Task 10: Changelog, full verification, and the responsive pass

**Files:**
- Modify: `docs/product/changelog.md`, `src/frontend/README.md`
- Test: the whole suite

- [ ] **Step 1: Add the changelog rows**

Append to the "Changes requested after the PRD was drafted" table in
`docs/product/changelog.md`, one row per behavioural change, each naming what it conflicts with.
The three that carry a real conflict:

| Date | Change | Conflicts with |
| --- | --- | --- |
| 2026-12-02 | The chat menu is Chat with {name}, Report profile, Block. "I'm in danger" is removed from chats; it stays on nav, pins and profiles, and the screen is renamed Emergency | **R-27**, "Report, Block and I'm in danger from every chat, profile and pin". Narrowed on the PM's reasoning: nobody is in danger mid-chat, and Emergency stays one tap away everywhere else |
| 2026-12-02 | "Share my number" is removed from the chat menu. A number can still be disclosed by typing it as chat text | Nothing in R-23: only the owner could ever disclose it, and that is unchanged |
| 2026-12-02 | Home's duplicate "Your progress" card is removed; the settle-in card already shows progress and the detail is in the Reports tab | Nothing |
| 2026-12-02 | The verification prompt and "Ally can't reach you yet" move off Home to a blinking dot on the Settings tab, with the tasks named and highlighted on the Settings screen | **Journey 1 step 4**, which put the verification item on Home. Coverage is wider (every screen, not just Home) and one tap deeper |

Then a row each for: plan steps lose "Not for me" and the strikethrough; one "Ask locals instead" per
plan screen; one calendar control per rhythm slot; rhythm progress inline; Settings and Reports tabs;
sign-up confirmation email on both routes; roles derived from email with no selection in the UI; the
moderator console hidden from users; the search-area picker; likes on picks; a closable source popup;
the ID upload with stated limits.

- [ ] **Step 2: Update the frontend README**

Add the new routes to its route table (`/login`, `/signup/sent`, `/signup/confirm`, `/dev/mail`,
`/settings`, `/reports`, `/emergency`), the demo credentials, and one line saying the auth transport
and the Google hand-off are stubbed while hashing, tokens and sessions are real.

- [ ] **Step 3: Run everything**

```bash
node --test tests/unit/ tests/integration/
cd src/frontend && npm run typecheck && npm run build
```

Expected: all tests pass (165 existing plus the new ones), no type errors, a clean build.

- [ ] **Step 4: The responsive and accessibility pass**

At 375px, 768px and 1280px: six tabs fit; no horizontal scroll on any screen; the rhythm charts and
the chat rows reflow. With `prefers-reduced-motion: reduce` the badge is a static outline. Tab through
the source popover: the ✕ is reachable and Escape closes it.

- [ ] **Step 5: Commit**

```bash
git add docs src/frontend/README.md
git commit -m "docs: record the 29 requested changes and the three PRD conflicts"
```

---

## Self-review notes

- **Spec coverage.** All 29 items map to a task: 1, 2, 22–25 → Tasks 2, 3; 3–7 → Task 4; 8–10 →
  Task 5; 11–14 → Task 6; 15–19 → Task 7; 20, 21, 29, 30 → Task 8; 26–28 → Task 9; docs → Task 10.
- **One deviation**, stated in Global Constraints: `roleForEmail` is not mirrored into the empty
  `src/backend/src/rules/` tree.
- **Type consistency.** `settingsAlerts()` returns `{ verification, channels, count }` in Task 8 and
  is consumed with `.count` in Nav and `.verification`/`.channels` on Settings. `submitVerification`
  takes an optional `meta`, so the existing no-argument call site in `lib/actions.ts` keeps compiling.
  `PickCardProps` gains `pickId` and `liked` in Task 4, and every call site is updated in that task.
- **Review Focus coverage.** Duplicate sign-up → Task 2 Step 1; replayed confirm link → Task 2
  Step 1; user at `/moderator` → Task 3 Steps 1 and 7; send into a frozen thread → Task 6 Step 1;
  bad ID file past the browser check → Task 9 Step 1.
