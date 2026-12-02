# Ally — auth, roles and screen changes

Design of record for the 30 changes requested on 2026-12-02. Status: approved in chat, awaiting
written review.

Scope: `src/frontend/`, `src/backend/src/rules/`, `tests/`, and one row set in
`docs/product/changelog.md`. The PRD and the HLD are **not** rewritten here.

## 1. Intent

Two things are being fixed at once.

**Ally has no identity.** `lib/store.ts` hardcodes `seed.CURRENT_USER_ID = "u-aarav"`, `app/page.tsx`
links straight into the app, and `/moderator` is reachable by anyone and advertised from the profile
screen. The product cannot tell a newcomer from a moderator, which makes items 22 to 25
unimplementable as stated.

**Several screens offer more than one way to do one thing**, which reads as indecision: four
suggestion chips under an open-ended ask bar, three CTAs per plan step, "Ask locals in this area" on
every step, Add-to-calendar and Remove side by side, a source popup with no way to close it.

Success is: a person signs up, confirms by email, logs in, and never sees a role choice or a
moderator console; a moderator is recognised by their email alone; and every screen listed below
offers exactly one honest action for each thing it does.

### Decisions taken, with reasons

| Decision | Chosen | Why |
| --- | --- | --- |
| Depth of auth | Stubbed in-process, visible dev mailbox | Matches the build's existing seam: the ten model calls and every outside API are stubbed, the rules are real. No provider keys, nothing leaves the machine, so ADR-0002 (all data in India) is not at risk. |
| Settings and Reports | Two new nav tabs | The request said "tab". It also makes Settings' three items and Reports' three reports one tap from anywhere. |
| Frozen threads | Frozen permanently; a new request opens a new thread | Keeps one-thread-per-question, which is the spine the whole chat model hangs off. |
| R-27 conflict | Narrow R-27, log it | Emergency stays one tap away from nav, pins and profiles, so the reachability the rule exists for survives; the menu loses an option that never made sense mid-chat. |

### Non-goals

Starting the NestJS app server. Real transactional email. Real OAuth. Rewriting the PRD or HLD.
Persisting ID document bytes.

## 2. Identity, session and roles (items 1, 2, 22–25)

### 2.1 Data

Two new collections in the existing `State` in `lib/store.ts`:

```ts
interface Account {
  id: string;
  email: string;              // lowercased, unique
  passwordHash: string | null; // null for a Google-created account
  via: "email" | "google";
  confirmedAt: string | null;
  userId: string;             // the User this account signs in as
}

interface Session { token: string; accountId: string; createdAt: string; }
```

Plus `confirmTokens: Array<{ token: string; accountId: string; expiresAt: string }>` and
`outbox: Array<{ to: string; subject: string; body: string; link: string | null; sentAt: string }>`.

`passwordHash` is `scrypt` from `node:crypto` with a per-account salt. Stubbed transport, real
hashing: a plaintext password column would be a wrong example to leave in the repo.

`Account.role` is **not stored**. It is derived from the email on every sign-in (§2.3), so there is no
field an attacker or a careless form can set.

### 2.2 Routes

| Route | Purpose |
| --- | --- |
| `/` | Welcome. Sign up with Google or email. "I already have an account" → `/login`. |
| `/login` | Email + password. The only other way in. |
| `/signup/sent` | "Check your email", with a link to the dev mailbox. |
| `/signup/confirm?token=` | Confirms, starts a session, redirects. |
| `/dev/mail` | The stubbed mailbox: renders `outbox`, newest first. Dev-only seam, labelled as such. |
| `/logout` | Clears the session. |

No route, form or action anywhere accepts a role. That is item 24, enforced structurally.

### 2.3 Role mapping (items 23, 25)

A new fixed rule, `src/frontend/lib/rules.ts`, mirrored to `src/backend/src/rules/roles.ts`:

```ts
export const MODERATOR_EMAILS: readonly string[] = ["moderator@ally.example.in"];
export type AccountRole = "user" | "moderator";
export function roleForEmail(email: string): AccountRole;
```

Comparison is on the lowercased, trimmed address. Everything not on the list is `"user"`; there is no
third role and no self-service path to `"moderator"`. `MemberKind` (`newcomer` / `settled`) stays what
it is — a user attribute, not a role — so role 1 of the request is "user, new or settled" exactly as
asked.

### 2.4 Flows

**Sign-up, email.** Validate address and a 12-character minimum (the placeholder already promises
it). Create the account unconfirmed, create a `User` with `status: "pending_consent"` and
`memberKind: "newcomer"`, mint a 48-hour confirm token, append the confirmation email to `outbox`,
redirect to `/signup/sent`. No session yet: confirmation is what proves the address.

**Sign-up, Google (item 1).** Asks for the Gmail address rather than pretending to run OAuth, then
takes the identical path including the confirmation email. The request asked for a confirmation email
on both routes, and a stub that silently skipped it on one would hide the step being demonstrated.

**Confirm.** Valid, unexpired, unused token → stamp `confirmedAt`, burn the token, start a session,
redirect by role: `"moderator"` → `/moderator`, `"user"` → `/consent`. Invalid or expired → an error
page with a resend button.

**Login (item 2).** Unknown email or wrong password → one generic "Those details don't match"
(no account enumeration). Unconfirmed → no session, a resend offer instead. Confirmed → session, then
the same role redirect. The seeded demo account `aarav@example.in` is created at boot, already
confirmed, with its password shown on the login screen so the seeded state stays reachable.

**Session.** Opaque 32-byte token in an `ally_session` cookie: `httpOnly`, `sameSite: "lax"`,
`secure` off localhost, 30 days.

### 2.5 Acting user

`lib/store.ts` reads `seed.CURRENT_USER_ID` in about forty places. Replacing that with a parameter on
every function would touch every page for no behavioural gain, so:

- `store.actingUserId()` returns `db().actingUserId`, defaulting to the seeded user.
- `requireUser()` (async, in `lib/auth.ts`) reads the cookie, resolves the account, calls
  `store.setActingUser(account.userId)`, and redirects to `/login` when there is no valid session.
- It is called in `app/(app)/layout.tsx`, `app/moderator/layout.tsx`, and the protected screens
  outside the shell (`/consent`, `/onboarding`, `/verify`). `/emergency` stays exempt, as today.

**This is correct only for a single-process demo store and wrong for a concurrent server**: two
simultaneous requests from different users would race on one module-level field. It carries a comment
saying so, beside the existing comment that says the same of the global store. The real server reads
the session per request; this is the same shape of stub, not a new kind of compromise.

### 2.6 Moderator isolation (item 22)

`app/moderator/layout.tsx` calls `requireUser()` then `notFound()` unless
`roleForEmail(account.email) === "moderator"` — 404, not 403, so the console's existence is not
confirmed to a user. The "Moderator console (staff)" link is deleted from the profile screen. A
moderator session gets a minimal moderator shell: no Home, Chats, Plan, Rhythm, Reports or Settings
tabs.

## 3. Ask and Curated (items 3–7)

- **Item 3.** Delete `SUGGESTIONS` and its chip row from `app/(app)/home/AskBar.tsx`. The mic stays;
  its stubbed transcript becomes a neutral phrase rather than one of the deleted chips.
- **Item 4.** Placeholder → **"Find a place, sort an errand, or build your routine"**. It names the
  three things Ally does and implies nothing it cannot do. The `sr-only` label and the `/ask` entry
  heading follow suit.
- **Item 5.** `User` gains `searchAreaId: string | null`, defaulting to `homeAreaId`. A new
  `AreaSelect` client component replaces the static "near HSR Layout" text in the Curated header: a
  `<select>` over `seed.areas` plus "Use my home area", submitting `setSearchAreaAction`. That one
  field then drives `forYou()`, `essentials()` and the area `askAction` defaults to, so the label a
  person changed and the area the next question searches cannot disagree. Changing it clears the
  cached `r-foryou` / `r-essentials` requests so picks are rebuilt for the new area, with distances
  recomputed from that area's centroid — a pick's distance must stay true to its area (PRD 8.1).
- **Item 6.** A `LikeButton` on `PickCard`, posting the existing `feedbackAction` with
  `action: "like"`. `recordFeedback` already writes a `Liked {name}` learning, so a like visibly
  changes "Based on what you told us" and stays individually removable (R-07). Liked state renders
  from `db().feedback`, so it survives a reload.
- **Item 7.** `SourceLink`'s popover gains a ✕ button (`aria-label="Close"`, 44px target) in the
  top-right, Escape-to-close, and click-outside-to-close.

## 4. Connect with locals (items 8–10)

- **Item 8.** "Questions about this list? Ask locals" at the foot of both Curated panes and of ask
  results, rendering the existing `AskLocalsForm`. Nobody is notified until the person taps it, so
  R-03's explicit consent is unchanged. For Curated — which has no request of its own — the action
  creates an `ask_locals` request carrying the pane's question text and the current search area.
- **Items 9, 10.** Already built at `/requests/[requestId]/people`: centroid pins, `PersonSheet`,
  "Message {first name}". Two changes only. A pin tap on phone widths opens the detail as a sheet
  over the map rather than a pane below the fold, so pin → detail → chat is one gesture. The
  duplicate Block button next to `SafetyMenu` is removed, leaving one Block per profile.

## 5. Chat lifecycle (items 11–14)

### 5.1 Menu (item 11)

`ChatPane`'s menu becomes **Chat with {name}** (scrolls to the composer, or is disabled when frozen),
**Report profile**, **Block**. "I'm in danger" and "Share my number" both go: the three options named
in the request are the whole menu. Disclosing your own number as chat text still works, which is the
only way rule 4 ever permitted it. `SafetyMenu` keeps Emergency for pins and profiles; a new
`compact` variant without it serves the chat menu, so the two call sites cannot drift.

### 5.2 Statuses (item 12)

`ThreadState` gains `"frozen"`. One derived status per thread, from the thread alone:

| Status | Derived from | Pill |
| --- | --- | --- |
| Helped | `outcome.helped === true` | `pill-safe` |
| Didn't help | `outcome.helped === false` | `pill-neutral` |
| Awaiting your answer | `outcome === null` | `pill-warn` |

`threadStatus(thread)` lives in `lib/rules.ts` and is the only place the mapping exists. Every row in
`/chats` renders collapsed, carrying its pill; expanding shows recent messages and, when awaiting,
the Yes/No question. A frozen thread shows the status it froze with — a 7-day timeout never looks
like a yes.

### 5.3 Freezing (items 13, 14)

- `recordOutcome` sets `state: "frozen"` after awarding. Lanterns are untouched: still a yes, once.
- `THREAD_FREEZE_DAYS = 7` in `lib/rules.ts`, with
  `shouldFreeze(thread, now): boolean` — true when `outcome === null`, state is not already frozen,
  and `now - (lastUsedAt ?? startedAt) >= 7 days`.
- `freezeStaleThreads()` runs at the top of `myThreads()` and `threadById()`. Lazy, because this
  build has no scheduler; the real system runs it on a BullMQ timer against the same rule.
- A frozen thread renders read-only: no composer, and `sendMessage` throws on a frozen thread so the
  freeze is enforced by the store and not only by the absence of a text box.
- Asking again creates a new request; messaging that person from its map opens a fresh thread.
  `openThread`'s existing reuse lookup is narrowed to non-frozen threads.

## 6. Plan, Rhythm, Settings, Reports (items 15–21)

- **Item 15.** Remove `textDecoration: line-through` from `PlanStepRow`. Done is carried by the
  status text alone.
- **Item 16.** Two CTAs: Done and Skip. `not_relevant` stays in `PlanStepStatus` so stored rows keep
  their meaning, and nothing writes it any more; its "Not for me" label is removed.
- **Item 17.** The per-step "Ask locals in this area" link goes. One "Ask locals instead" sits at the
  foot of the Plan screen, carrying the plan's context rather than a step's.
- **Item 18.** Add to Google Calendar renders only when `calendarEventId === null`; **Remove from
  calendar** only when it is set, clearing `calendarEventId` and `calendarConsentAt`. Never both. Slot
  deletion becomes a separate, clearly-labelled "Remove from rhythm". Per-write calendar consent is
  unchanged (R-25). `AddSlot` gains a free-text title path for non-place items, with **Call mom** as
  its example; `addSlot` already accepts `placeId: null`.
- **Item 19.** A "Your progress" section inline at the foot of Rhythm, replacing the
  "See your progress" link. Three small hand-rolled SVG charts — slots kept per weekday, how many are
  calendar-backed, current streak — theme-aware, with the numbers also in text for screen readers. No
  settle-in status: that stays the Settle-in screen's progress bar.
- **Item 20. Settings tab**, at `/settings`: profile and learned lines, then **How Ally reached you**
  (the existing `ConnectionsSection`), **Check-in settings**, **Delete account**. The private
  attributes block stays here, still "never shown to anyone". It also carries the two outstanding-task
  messages moved off Home — see §6.1.
- **Item 21. Reports tab**, at `/reports`: **Helping others and its impact** (today's `/me/impact`),
  **Settle-in progress** (plan progress and the settled instrument), **Rhythm report**. Abuse reports
  keep their own route, reached from the Emergency screen and the report flow, not from this tab.
- **Nav** becomes Home · Chats · Plan · Rhythm · Reports · Settings. `/me/*` routes redirect to their
  new homes so existing links keep working.

### 6.1 Outstanding tasks move from Home to Settings (item 29)

Home currently carries two standing prompts: the blinking "Your verification isn't done yet" card and
`ConnectPrompt`, "Ally can't reach you yet". Both leave Home. In their place:

- **The badge.** The Settings nav item carries a small red dot, blinking, whenever at least one task
  is outstanding — verification not `verified`, or no contact channel connected. One dot for any
  number of tasks, in both nav forms, from one `settingsAlerts()` call so the two cannot disagree.
  It reuses the existing `.blink` class, which already degrades to a static high-contrast outline
  under `prefers-reduced-motion` — the accessibility alternative the frontend spec requires. The nav
  link gets an accessible name extension ("Settings, 2 things need you") so the dot is not the only
  carrier of the information, and the dot itself is `aria-hidden`.
- **On Settings.** A summary block at the top names each outstanding task and links down to its
  section — "Verify your ID · 2 of 14 days left" and "Ally can't reach you yet". Each target section
  is highlighted on arrival: the accent border already used for an active card, plus
  `scroll-margin-top` so the heading is not hidden under the sticky header. The highlight comes from
  `?task=verification` / `?task=channels` on the link, so a plain visit to Settings is calm and only
  an arrival from the summary or the badge highlights anything.
- **What this gives up, deliberately.** Journey 1 step 4 put the verification item on Home precisely
  so it is unmissable, and the "14 days then the account is removed" deadline is real. The badge plus
  the summary keeps it visible from every screen rather than only Home, which is arguably better
  coverage — but it is one tap further away, and that is a PM decision, recorded here and in the
  changelog against Journey 1 step 4.
- Nothing becomes blocking. Verification still blocks nothing before day 14 (R-06), and an unconnected
  channel still blocks nothing at all.

### 6.2 Home loses the duplicate progress card (item 30)

Home's right rail carries both a "Your settle-in plan" card with its progress bar and a separate
"Your progress" card linking to `/me/progress`. The second goes: the settle-in card already shows
where the person is up to, and the detail now lives in the Reports tab (§6, item 21). Home's right
rail becomes settle-in plan, last question, history — three cards, no duplication.

**One assumption to confirm:** "the setting tab at the hamburger" — this app has no hamburger menu;
navigation is a side rail above 860px and a bottom bar below it. I am badging the **Settings tab** in
both forms. If you meant the six tabs should collapse into a hamburger "More" menu on phones, that is
a nav restructure and I'll spec it separately.

## 7. Emergency, ID upload, Lanterns (items 26–28)

- **Item 26.** `/danger` → `/emergency`, titled **Emergency**, with a redirect from the old path.
  "Block someone" is removed; blocking belongs to a person, and this screen has no person in it.
  Nav, pins and profiles keep their one-tap link. Nothing else about the screen changes: still
  outside the shell, still statically rendered, still recording nothing.
- **Item 27.** A real `<input type="file" accept="image/jpeg,image/png,image/heic">` on `/verify`,
  stating **JPEG, PNG or HEIC, up to 5 MB** above the control. New tested rules:

  ```ts
  export const ID_UPLOAD_FORMATS = ["image/jpeg", "image/png", "image/heic"] as const;
  export const ID_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
  export function idUploadRejection(file: { type: string; size: number }): string | null;
  ```

  Checked in the browser for immediacy and again in the server action, which is the one that counts.
  On success the same screen shows, without navigating: **"ID uploaded successfully. Our team will
  review and get back to you shortly."** `verificationState` → `submitted`.

  The bytes are deliberately discarded; only type, size and a timestamp are kept. Nothing in this
  build can store a government ID encrypted on servers in India, and the screen promises exactly
  that. Keeping the file anyway would break the promise the screen makes; the note under the control
  says plainly that the file is not retained in this build.
- **Item 28.** A `LanternIcon` SVG component, drawn from the two lanterns in `components/Logo.tsx`,
  beside the Lantern count on the profile screen and on `PersonSheet`. Decorative: `aria-hidden`,
  with the count as text.

## 8. Testing

Rules are build-blocking at 100% branch coverage, so every new rule arrives with unit tests.

**Unit, `tests/unit/rules.test.ts`:** `roleForEmail` (listed, unlisted, case and whitespace variants,
empty); `threadStatus` for all three states; `shouldFreeze` at 6 days, exactly 7, 8, already-answered
and already-frozen; `idUploadRejection` for each accepted type, a rejected type, exactly 5 MB, and
over.

**Unit, new `tests/unit/auth.test.ts`:** password hash round-trip and rejection; confirm-token
single-use and expiry; session issue and revoke.

**Integration, `tests/integration/behaviour.test.ts`:** sign-up queues exactly one confirmation email
for email *and* Google; an unconfirmed account cannot log in; confirm → session → role redirect; a
user is refused `/moderator` and a moderator is not given user tabs; no route accepts a role field;
answering an outcome freezes the thread and `sendMessage` then throws; a 7-day-stale thread freezes
while keeping its awaiting status; changing the search area rebuilds picks with distances from the new
centroid; `settingsAlerts()` reports both outstanding tasks, one task, and none.

Existing privacy tests must keep passing untouched: no `gender` or `age` outside
`private_attributes`, and `publicPerson` gaining no field.

## 9. Documentation

`docs/product/changelog.md`, in the existing "Changes requested after the PRD was drafted" table: one
row per behavioural change, and for the R-27 narrowing the reason as given — nobody is in danger
mid-chat, and Emergency stays one tap away from nav, pins and profiles. R-27's wording in the PRD is
left to the PRD's own revision; the changelog is what records the divergence, as it already does for
the five mandatory onboarding questions against R-03.

## 10. Risks

| Risk | Handling |
| --- | --- |
| The acting-user field races under concurrency | Documented at the call site as demo-only, mirroring the existing global-store note. Removed when the NestJS server lands, which resolves the session per request. |
| Deleting "Share my number" removes the explicit disclosure affordance | Typing a number as chat text still works, which is the only mechanism rule 4 ever allowed. Flagged for the PM: this one was requested implicitly, by not being in the list of three. |
| Six nav tabs crowds a 360px phone | Icon-plus-label at the existing sizes fits six at 360px; checked at that width before completion. |
| Moving the verification prompt off Home makes a real 14-day deadline easier to miss | The badge is visible from every screen, not only Home, and the Settings summary names the days left. Recorded against Journey 1 step 4 as a PM decision (§6.1). |
| `not_relevant` left in the type with no writer | Deliberate: dropping it from the union would change the meaning of rows that already hold it. |
