# ID verification

**The PRD specifies this two ways, and the contradiction is unresolved.** It is HLD section 15 item 1 and
it must be closed before this module ships. This spec is written so that either route is a configuration
change rather than a rewrite.

| Source | Says |
| --- | --- |
| PRD R-06 | "upload a government ID, **automatic check** that also confirms the person is 18 or over" |
| PRD Journey 1 step 5 | "The ID is **checked automatically**; a verified badge appears" |
| PRD Journey 1 step 6 | "**A moderator checks the ID by hand.** If it fails, the newcomer is told why" |
| PRD 10.3 | ID check: "**None: a moderator checks by hand**", cost "Moderator time" |
| PRD 5.7 | "Which route a private app may use is **still open**; confirm before build" |

**Default until the PM decides: manual review**, because it is the one the PRD states twice in its
integrations table and its journey, it needs no vendor contract, and it cannot be wrong about a document
type it has never seen. `ManualReviewProvider` is the shipped implementation.

**Location:** `src/backend/src/modules/verification/`.

---

## 1. What verification does and does not do

| | |
| --- | --- |
| **Blocks** | Nothing, before day 14 |
| **Grants** | A verified badge on the profile, and inclusion in the safety-flag percentage |
| **Confirms** | That the person is **18 or over** (PRD 8.2: adults only) |
| **Deadline** | 14 days from sign-up, then **the account is removed** (PRD 8.5) |

PRD Journey 1 step 4 is explicit: the verification item "is not part of sign-up and blocks nothing". A
person has **full access while unverified**, with their profile shown as unverified so others can judge
how much weight to give them (PRD 2.4). `verification.rule.ts` expresses this as `accessLevel()`
returning the constant `'full'`, so any future attempt to gate a feature behind verification has to
delete a function with a test on it.

---

## 2. The provider interface

```ts
export interface VerificationProvider {
  readonly kind: 'manual' | 'automated';

  /** Called once per submission. Returns immediately; the decision may be async. */
  submit(args: {
    verificationId: string;
    storageKey: string;
    docType: IdDocType;
  }): Promise<{ accepted: true } | { accepted: false; reason: string }>;

  /** Automated providers only. Manual returns null and the moderator decides. */
  poll?(verificationId: string): Promise<VerificationDecision | null>;
}

export type VerificationDecision = {
  status: 'passed' | 'failed';
  ageConfirmed18Plus: boolean;
  failureReason?: string;
  decidedBy: string | null;        // null = automated
};
```

`ManualReviewProvider.submit` opens a `moderation_cases` row with `kind = 'id_check'` and returns
`{ accepted: true }`. There is no `poll`.

An automated provider, if one is chosen, implements `poll` and is driven by a BullMQ repeatable job.
**Nothing else in the codebase changes.** The state machine, the reminders, the removal sweep and every
user-visible string are identical either way, which is the point of writing it this way before the
decision is made.

---

## 3. Upload

### 3.1 Two steps, so the file never passes through the app server

```
POST /verification/upload-url   { docType, contentType }
  → { url, storageKey, expiresIn: 300 }
  → client PUTs the file directly to the private bucket
POST /verification              { storageKey, docType }
  → { status: 'submitted' }
```

| Rule | Value |
| --- | --- |
| Accepted types | `image/jpeg`, `image/png`, `image/heic`, `application/pdf` |
| Maximum size | 10 MB, enforced by the bucket as well as the API |
| URL lifetime | `UPLOAD_URL_TTL_S`, 300 seconds |
| Path | `id-documents/<userId>/<verificationId>.<ext>` |
| Bucket | Private, encrypted at rest, in an India region. **No public read policy exists** |

The storage policy lets a member **insert** into their own folder and nothing else: no read, no list, no
update, no delete. Reads happen server-side only. See
[`supabase-schema.sql`](supabase-schema.sql) section 15.

### 3.2 Who may ever read the image

PRD 9.4: "ID images encrypted, readable only by the verification check and, for failed checks, the
moderator."

| Actor | Access |
| --- | --- |
| The uploader | **No read-back.** They can re-upload, not retrieve |
| The verification path | Read, server-side, via the service role |
| A moderator | Read, **only** for a case in `escalated` or `failed` state, and the read is audit-logged |
| Anyone else, including super admin, outside a case | None |

Every moderator read writes an `audit_log` row with the verification id. An unexplained read is
therefore visible after the fact.

---

## 4. The state machine

```mermaid
stateDiagram-v2
    [*] --> unverified: sign-up, due in 14 days
    unverified --> submitted: upload
    submitted --> verified: decision passed and 18+
    submitted --> failed: decision failed
    submitted --> escalated: attempt N failed, N = RULE_FAILED_ID_ATTEMPTS
    failed --> submitted: upload again
    escalated --> verified: moderator accepts a valid ID
    escalated --> removed: still unresolved at day 14
    unverified --> removed: day 14, never submitted
    failed --> removed: day 14, still failing
    verified --> [*]
    removed --> [*]
```

`users.verification_state` mirrors the latest `id_verifications` row. The transition is the only writer;
nothing else sets that column.

### 4.1 Under-18

A decision with `ageConfirmed18Plus: false` is **not** an ordinary failure. It opens a
`moderation_cases` row with `kind = 'underage'`, and the moderator removes the account
(PRD 8.2: "An account found to belong to someone under 18 is removed by the moderator"). The AI or
provider flags; a person decides.

### 4.2 `RULE_FAILED_ID_ATTEMPTS` is UNSET

PRD Journey 1 step 6 says "after a set number of failed attempts (for example, three)". PRD 8.6 says "An
ID check fails three times". PRD 7.5 lists the number as **still open**, and HLD section 15 item 6
carries it.

**Behaviour while unset:** every failure escalates to the moderator on the **first** failure. That is the
conservative reading — a person gets help sooner rather than retrying blindly — and it makes the missing
decision visible in the moderator queue's volume rather than hidden behind a guessed three.

---

## 5. Reminders and removal

### 5.1 The reminder schedule

`verification.rule.ts`, `reminderDueAt`. Days **3, 7, 11 and 13** after sign-up, on the person's chosen
channels, stopping as soon as the state becomes `verified`.

| Day | Message |
| --- | --- |
| 3 | "Your verification isn't done yet. Upload a government photo ID, such as Aadhaar, within 14 days." |
| 7 | The same, with 7 days left |
| 11 | The same, with 3 days left |
| 13 | **"Tomorrow is the last day."** Explicit, because the consequence is account removal |

The item **blinks** on S3 and in the main menu until done (PRD Journey 1 step 4), which is the in-app
half of the same reminder.

### 5.2 The day-14 sweep

A BullMQ repeatable job, hourly:

```sql
select id from users
where verification_state <> 'verified'
  and status not in ('removed')
  and verification_due_at <= now();
```

For each: `status = 'removed'`, `removed_at = now()`, `erase_after = now() + RULE_ERASURE_DAYS`,
sessions revoked, and a final message saying why and that they can sign up again with a valid ID.

Hourly rather than daily so that nobody is removed hours before or after their actual deadline. The
partial index `idx_users__verification_sweep` makes this query cheap.

**Removal is not deletion.** The erasure job handles the data 30 days later, per PRD 9.5.

---

## 6. What verification changes elsewhere

| Surface | Unverified | Verified |
| --- | --- | --- |
| Profile sheet (S10, S12) | "Unverified" label, shown plainly | Verified badge |
| Can be notified as a helper | ✓ | ✓ |
| Can ask, get picks, chat | ✓ | ✓ |
| Their place flag counts toward the safety percentage | **✗** | ✓ |
| Can host an open plan (Phase 1) | ✗ | ✓, above a Lantern level |

The safety-flag row is the one that matters most. `place_flags.author_verified` is **snapshotted at write
time**, so someone verified when they flagged keeps their contribution even if later removed, and someone
who flagged while unverified never gains one by verifying afterwards. See
[`grounding-and-confidence.md`](grounding-and-confidence.md) section 7.

---

## 7. S6 states

PRD 7.2. Each is a distinct render, not a variant of a spinner.

| State | Shows |
| --- | --- |
| Not started | Why Ally asks, days left, which government photo IDs work (such as Aadhaar), how the ID is stored |
| Checking | "Your ID is being checked" |
| Verified | The badge, and the item stops blinking everywhere |
| Failed | **The reason**, and Try again |
| Escalated | "We'll be in touch to help you verify" |
| Overdue | Reminder copy with days left; at day 14 the account is gone |

### Moderator-side

A `kind = 'id_check'` case shows the image, the declared document type, the attempt number and prior
attempts. Actions: **Accept** → verified; **Request a valid ID** → `failed` with a reason the person
sees; **Escalate to underage** → opens an `underage` case.

**The queue shows how long each ID has waited**, and the super admin is alerted when the backlog grows
(PRD 10.6). That threshold is one of the unset alert thresholds in HLD section 15 item 4.

---

## 8. Tests

| Test | Asserts |
| --- | --- |
| `verification.rule.spec.ts` | Every row of the test-vector table in [`fixed-rules.md`](fixed-rules.md) section 7 |
| `access-while-unverified.spec.ts` | Ask, picks, chat, plan, rhythm and being notified all work while unverified |
| `day14-sweep.spec.ts` | Removal at the due time; a verified account is untouched; a pending submission is not a failure |
| `reminders.spec.ts` | Days 3, 7, 11, 13; reminders stop on verification; the day-13 copy differs |
| `underage.spec.ts` | `ageConfirmed18Plus: false` opens an `underage` case and never auto-removes |
| `upload-policy.spec.ts` | A member can insert into their own folder and cannot read, list, update or delete |
| `no-read-back.spec.ts` | No endpoint returns an ID image to its uploader |
| `moderator-read-audit.spec.ts` | Every moderator image read writes an `audit_log` row |
| `provider-swap.spec.ts` | Swapping `ManualReviewProvider` for a stub automated provider changes no user-visible string and no state transition |
| `flag-snapshot.spec.ts` | `author_verified` is fixed at write time in both directions |
