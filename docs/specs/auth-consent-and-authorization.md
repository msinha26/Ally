# Auth, consent and authorisation

Three separate concerns that are often conflated. **Authentication** is who you are. **Consent** is what
you have agreed Ally may do with your data. **Authorisation** is what you may touch. All three gate every
request, in that order.

**Location:** `src/frontend/lib/auth/`, `src/backend/src/modules/{auth,consent}/`,
`src/backend/src/common/guards/`.

---

## 1. Authentication

### 1.1 Two methods, both via Auth.js in the Next tier

| Method | PRD | Flow |
| --- | --- | --- |
| Google (Gmail) | R-01, S1 | OAuth 2.0 authorisation code with PKCE. Scopes: `openid email profile`. **Not** the Calendar scope, which is requested separately and later, only if the person wants a rhythm slot in their calendar |
| Email and password | R-01, S1 | Email plus password, confirmed by email, "as on any app" |

Password rules: minimum 12 characters, hashed with **Argon2id** (memory 19 MiB, iterations 2,
parallelism 1), checked against a breached-password list on set. No composition rules, no forced rotation.

### 1.1a The Google flow, as implemented (MEP frontend)

The whole of the Google row exists in this build, behind two environment keys. With
`GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` set the flow is live; without them S1 and
S1b keep the address-only hand-off, and a key in the environment is the whole difference.

| | |
| --- | --- |
| Module | `src/frontend/lib/google-oauth.ts`, plus `GET /api/auth/google/start` and `GET /api/auth/google/callback` |
| Scope | `openid email profile` exactly. The Calendar scope is unreachable from sign-in: it lives in `lib/google-calendar.ts` with its own pair of routes, and `google-oauth.test.ts` asserts the sign-in URL never carries it |
| Consent redirect | `prompt=select_account`, PKCE S256 (`RFC 7636`); the state and verifier ride in httpOnly cookies with a 600-second life, single-use and cleared on the callback |
| Token check | The id_token is verified against Google's tokeninfo endpoint, not parsed locally; `aud`, `iss` and `email_verified` are then enforced in code, and text from Google is data, never instructions (PRD 11.3) |
| Egress | `accounts.google.com` and `oauth2.googleapis.com`, both on the allowlist (external-integrations.md section 1) |
| Account policy | An existing address: `confirmViaGoogle` if the account was unconfirmed (possession of the address is the account's own proof), then a session and the role-derived redirect. A new address: an account is created and the confirmation email is sent (item 1), no session |
| Anti-enumeration | Preserved end to end: whether an address has an account or not, the answer is the same "check your email" page |

### 1.2 Session

```ts
// Next tier. Auth.js with a database session, not a JWT session.
cookie: {
  name: '__Host-ally.session',
  httpOnly: true, secure: true, sameSite: 'lax', path: '/',
  maxAge: 60 * 60 * 24 * 30,        // 30 days, rolling
}
```

A database session rather than a stateless JWT, for one reason that matters here: **a removed or
suspended account must lose access immediately, not at token expiry.** An upheld report removes an
account (R-29), and a removed person must not be able to keep using the app for the rest of a token's
life.

### 1.3 The web tier to app server hop

The Next tier mints a short-lived token from the session and presents it to the app server:

```ts
// Signed with API_JWT_SECRET, which is distinct from AUTH_SECRET.
{ sub: userId, iat, exp: iat + 120, aud: 'ally-api', jti }
```

**The app server re-validates on every request**, and does not trust the token's claims beyond `sub`:

1. `jti` not replayed (Redis, 120 s window)
2. `users.status` is `active`, `onboarding` or `pending_consent` — never `suspended` or `removed`
3. roles and staff role read from the database, **never from the token**

A stale token for a just-removed account fails at step 2, which is the whole point of the design.

### 1.4 Rate limits

| Route | Limit |
| --- | --- |
| `POST /auth/email/login` | 10 per minute per IP, 5 per hour per email |
| `POST /auth/email/register` | 5 per hour per IP |
| Password reset request | 3 per hour per email |

A failed login returns the same message and the same timing whether the email exists or not.

---

## 2. Consent as a gate, not a flag

### 2.1 The hard rule

**No endpoint that collects or processes personal data succeeds before a current `consents` row exists.**
PRD R-02: "No one can continue without agreeing; consent is stored with the date and time."

```ts
@Injectable()
export class ConsentGuard implements CanActivate {
  // Returns 403 { error: { code: 'consent_required', version: '<current>' } }
}
```

Applied to every route except: the auth routes, `GET /consent/current`, `POST /consent`,
`GET /safety/emergency` and `GET /auth/session`. **The emergency route is deliberately exempt** — S17
must work for anyone, instantly, with no gate and no network dependency.

### 2.2 What the consent screen must say

S2, per R-02 and PRD 7.2. All five, and the screen does not pass review without them:

1. What data Ally uses, and why.
2. **That every chat message is checked for obscene, abusive or sexual content.**
3. **That a moderator can read a conversation only when someone reports it and agrees to share it.**
4. **That a moderator may be alerted when a message signals real distress.**
5. The person's data rights under DPDP: see, correct, delete.

Actions: **Agree** → S3. **Not now** → back to S1, **no data kept** — the half-created `users` row is
deleted, not left as `pending_consent`.

### 2.3 Versioning

`consents` is append-only. A new consent version does not silently apply: the next sign-in shows S2 again
with the new version, and until it is granted the gate returns `403 consent_required` with the version,
which the client uses to render the right screen.

```sql
-- One active grant per version per user, enforced by a partial unique index.
create unique index uq_consents__active_version
  on consents (user_id, version) where revoked_at is null;
```

### 2.4 Consent is per-action. One never implies another

PRD 8.7's autonomy boundary, as separate grants. Each is its own explicit yes, recorded in its own place:

| Action | Grant | Recorded in |
| --- | --- | --- |
| Collect and process personal data | S2 | `consents` |
| Show my public summary to others | A switch on S5 or S15, off until agreed | `profile_public_summaries.agreed_at` |
| Notify locals about my request | The confirm control on S8 | `requests.status` moves past `awaiting_consent` |
| Write to my Google Calendar | A confirm on S14, per write | `rhythm_slots.calendar_consent_at` |
| Share a rhythm slot with a companion | Both people say yes | `rhythm_slots.companion_consent_at` |
| Share this conversation with a moderator | A toggle on the report sheet | `reports.conversation_shared` |
| Message me on WhatsApp | Channel choice at onboarding or on S15 | `checkin_schedules.channels` |

Three of these are enforced by database check constraints as well as by code, because they are the ones
where a bug would be invisible: a public summary cannot be `visible` without `agreed_at`, a calendar
event id cannot exist without `calendar_consent_at`, and a companion cannot be set without
`companion_consent_at`.

---

## 3. Authorisation

### 3.1 Roles

Additive capabilities, not exclusive types. **One account can be both a newcomer and a helper**
(PRD Journey 13: "one account does both").

| Role | Determined by |
| --- | --- |
| `newcomer` | Any active account. Everyone can ask |
| `helper` | A `helper_settings` row with `stopped = false` and not currently paused |
| `partner_admin` | `partners.admin_user_id` points at this user |
| `moderator` | `users.staff_role = 'moderator'` |
| `super_admin` | `users.staff_role = 'super_admin'`. Implies moderator |

### 3.2 Four composable checks

Evaluated in the API, **never in the UI**.

```ts
type Policy =
  | { role: Role }
  | { owns: 'request' | 'thread' | 'profile' | 'report' | 'slot' | 'plan' }
  | { related: 'notified_for_request' | 'in_thread' | 'companion_of_slot' }
  | { consent: 'data' | 'conversation_shared' };

// Every policy in the array must pass.
export function Authorize(...policies: Policy[]): MethodDecorator;
```

| Check | Question |
| --- | --- |
| **role** | Does this account hold the role? |
| **ownership** | Is the subject row this user's own? |
| **relationship** | Was this helper actually notified for this request? Are these two in this thread? |
| **consent** | Is there a current grant? For a reported thread, is `conversation_shared` true? |

**Postgres row-level security backs the ownership checks** so that an application bug cannot leak another
user's rows. The app server uses the service role and bypasses RLS, so RLS is defence in depth against a
leaked client key, not the primary control. See
[`supabase-schema.sql`](supabase-schema.sql) section 14.

### 3.3 The permissions matrix

| Capability | Newcomer | Helper | Partner admin | Moderator | Super admin |
| --- | --- | --- | --- | --- | --- |
| Ask, get picks, follow a plan, keep a rhythm | ✓ | ✓ | — | — | — |
| Be notified for others' requests | — | ✓ | — | — | — |
| See own profile and learnings | ✓ | ✓ | ✓ | ✓ | ✓ |
| See another member's public summary | only those surfaced for a live request | only the requester routed to them | — | both parties on an open case | ✓ |
| Read a chat thread | own threads | own threads | — | **only a reported thread, and only with the reporter's consent** | ✓, logged |
| See gender or age group | **never** | **never** | **never** | **never** | **never** |
| Aggregate counts for their org | — | — | ✓ Phase 1 | — | ✓ |
| Decide a report, remove or relabel | — | — | — | ✓ | ✓ |
| Change another user's data | — | — | — | only via a case action | ✓, logged |
| Read the audit log | — | — | — | — | ✓ |

### 3.4 The two absolute rules

Not policies. Properties of the system, each with a test named after it.

**Gender and age group are never visible to any other user, including moderators and super admins**
(R-05, PRD 8.3). Enforced four ways, deliberately redundant:

1. They live in `private_attributes`, a separate table from `users`.
2. `SELECT` on that table is revoked from every client role.
3. No response DTO has a field for either. The Profile builder's output schema has none either, so a
   model cannot produce one.
4. `privacy.spec.ts` walks every people-facing endpoint and asserts the exact field set.

Nothing in the codebase is named `gender` or `age` outside that table and the one matching predicate that
reads it, so a grep for either term is a privacy review.

**Ally never shares a phone number, email or exact location.** Only the owner can disclose their own, as
chat text (`contact.rule.ts`, `mayShareNumber`). There is no administrative override and no moderator
exception: staff is not a branch in that function. Map pins are plotted at `areas.centroid` and the pin
payload carries no coordinate of any person.

### 3.5 Middleware order

Every request, in this sequence:

```
request id + trace → rate limit → authentication → account status
  → authorisation policy → consent → Zod validation
  → handler
  → response schema check → audit log (where auditable)
```

The response schema check is not ceremony. It is the last chance to catch a DTO that has grown a field it
should not have, and it fails the request rather than leaking.

---

## 4. Account lifecycle

| State | Entered when | Access |
| --- | --- | --- |
| `pending_consent` | Account created, S2 not yet agreed | Nothing but S2 |
| `onboarding` | Consent granted | S3, S4, S5, S6. **Ask and For-you are hidden**, because Ally cannot help without a profile |
| `active` | Profile confirmed on S5 | Everything |
| `suspended` | Second content strike, or a moderator placing an account under review | Read-only; cannot send messages or be notified |
| `removed` | Day 14 unverified, or an upheld report, or self-deletion | None. Cannot return (R-29) |

### 4.1 Deletion and erasure

`DELETE /me` with `{ confirm: "DELETE" }`:

1. `users.status = 'removed'`, `removed_at = now()`, `erase_after = now() + RULE_ERASURE_DAYS`.
2. Sessions revoked immediately; the account is unreachable from that moment.
3. A nightly job past `erase_after` anonymises `users` and hard-deletes dependents.
4. **Kept:** `reports` and `moderation_actions` for `RULE_REPORT_RETENTION_DAYS` (one year, for safety),
   and `audit_log`, which retains the action but not the content.
5. `lantern_events` rows are retained with the user id nulled, so another person's impact report stays
   arithmetically correct.

PRD 9.5: erased within 30 days of deletion or removal.

---

## 5. Tests

| Test | Asserts |
| --- | --- |
| `consent.guard.spec.ts` | A deny case for **every** personal-data endpoint with no consent row; the five exemptions pass |
| `consent-version.spec.ts` | A superseded version returns `consent_required` with the current version |
| `session-revocation.spec.ts` | A removed account's live session fails on the next request, not at expiry |
| `jwt-replay.spec.ts` | A reused `jti` inside the window is rejected |
| `privacy.spec.ts` | Field-by-field, no people-facing response carries gender, age, phone or email |
| `authorize.spec.ts` | One allow and one deny per policy, for every endpoint |
| `rls.spec.ts` | With an anon key, each table returns only the acting user's rows; `private_attributes` returns nothing |
| `escalation.spec.ts` | A client role cannot set `staff_role` or `lanterns` on its own row |
| `erasure.spec.ts` | The 30-day sweep; reports survive one year; the audit log keeps the action |
| `not-now.spec.ts` | Declining consent on S2 leaves **no** user row behind |
