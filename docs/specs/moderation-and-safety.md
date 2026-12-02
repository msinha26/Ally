# Moderation and safety

Report, block, emergency, the moderator queue, the 6-hour decision, and the audit trail.

**The rule that shapes everything here: the AI only flags; a person decides** (PRD 2.8). No automated
action removes, relabels or suspends an account except the two the PRD specifies explicitly — the
second content strike suspends pending review, and the day-14 verification sweep removes. Neither is a
judgement.

**Location:** `src/backend/src/modules/moderation/`, `src/frontend/app/moderator/`.

---

## 1. "I'm in danger" — S17

The highest-stakes screen in the product and the simplest. Specified first because its constraints are
unusual.

| Requirement | Implementation |
| --- | --- |
| Reachable from every chat, profile, map pin and the main menu | A `SafetyMenu` component mounted in all four |
| **Renders with no network round trip** | The route is statically rendered; the numbers are build-time constants from `SAFETY_*` env vars |
| Exempt from the consent gate | Listed in the `ConsentGuard` exemptions. Anyone, any state, instantly |
| Call 112 | `tel:112`, which **dials in one tap on a phone**, and displays the number on a laptop |
| Also offered | Report this person, Block |
| **Records nothing** | "Ally records nothing more unless a report is filed" (PRD Journey 11) |

The last row is a requirement, not an omission. Ally cannot know what happens after that call, so it does
not log the tap, does not alert anyone, and does not create a case. A person in danger is not a telemetry
event.

`danger-offline.spec.ts` loads the route with the network disabled and asserts the number is on screen.

---

## 2. Block

| Property | Rule |
| --- | --- |
| Effect | **Immediate** |
| Direction | Mutual in effect: neither can message the other or see them on a map |
| Disclosure | **The blocked person is not told**, and no response ever reveals a block exists |
| Where enforced | The matching service, the chat gateway, and every people-facing query |
| Reversible | Yes, by the blocker |

A block filters candidates in **both** directions in the matching SQL, so a blocked helper is absent
rather than ranked last. Absence is indistinguishable from "did not fit", which is what makes the
non-disclosure real rather than cosmetic.

---

## 3. Report — S16

### 3.1 The report sheet

| Field | Detail |
| --- | --- |
| Reason | harassment · fake profile · broker not labelled · unsafe behaviour · spam · other |
| Details | Free text, optional |
| **"Share this conversation with the moderator"** | An explicit toggle. **Default off** |
| Block too | A checkbox, applied in the same request |

### 3.2 The consent toggle is the most important control in this module

```sql
constraint ck_reports__share_needs_thread
  check (thread_id is not null or conversation_shared = false)
```

PRD 9.4: "Moderators see only reported conversations, and only with the reporter's consent." PRD 7.2 S20:
the moderator "reads the reported chat only because the reporter shared it."

Enforced in three places, deliberately redundant because a bug here reads someone's private messages:

1. The check constraint above.
2. `app.thread_shared_for_moderation()`, a security-definer predicate behind the RLS policies on
   `threads` and `messages`.
3. The case-detail DTO omits the thread entirely when the flag is false — it is not fetched and nulled,
   it is never fetched.

A report with the toggle off is still actionable. The moderator sees the reason, the details, both
profiles and the prior history, and decides on that. They do not get to read the conversation.

### 3.3 After filing

1. `reports` row written. Block applied immediately if chosen.
2. **Report triage** runs (an AI call) and returns an urgency, which `sla.rule.ts` clamps into the band
   for this kind and reason. The model can order within a band; it cannot move harassment out of
   Critical.
3. `moderation_cases` row opens with `sla_due_at = now() + 6 hours`.
4. The reporter sees confirmation, and the status in **My reports**.

### 3.4 My reports

| Status | Meaning |
| --- | --- |
| Received | Filed, not yet opened |
| Under review | A moderator has it |
| Decided | Resolved |

The outcome is shown **without private details**, in the PRD's own words:

> "This person was removed from Ally on [date] and can't come back."

No other information about the subject is disclosed, whatever the outcome.

---

## 4. The queue — S20

### 4.1 Ordering

```sql
select * from moderation_cases
where state <> 'decided'
order by urgency desc, sla_due_at asc;
```

Backed by `idx_moderation_cases__queue`. The same query drives the queue and the SLA alarm, so the two
cannot disagree about what is urgent.

### 4.2 Urgency bands

From `sla.rule.ts`. **Harassment and safety first** (PRD 7.2 S20).

| Band | Score | Cases |
| --- | --- | --- |
| Critical | 95 | `distress`; a report of harassment or unsafe behaviour; `underage` |
| High | 75 | an `ai_flag` from the chat content check; `misuse` on a repeat |
| Medium | 50 | a report of a fake profile or an unlabelled broker |
| Low | 25 | a report of spam or other; `id_check` |

`+10` per prior upheld report against the same subject, capped at 100.

### 4.3 Case detail

| Element | Shown |
| --- | --- |
| The reason and details | Always |
| Both profiles | Always |
| Prior reports against the subject | Always |
| The AI flag's reason | Always, when the case came from a flag |
| **The reported conversation** | **Only when `conversation_shared` is true** |
| Time remaining | Always. Cases **close to 6 hours are marked** |

### 4.4 Actions

Exactly these, per R-29 and PRD 7.2 S20:

| Action | Effect |
| --- | --- |
| No action | Case decided. The reporter is told |
| Relabel as broker | `account_flags` gains `broker`. The label then appears on the profile and every reply |
| Relabel as business | Same with `business` |
| **Uphold and remove** | `users.status = 'removed'`; **all Lanterns lost** via a compensating ledger entry; sessions revoked; the person is told why, **with the offending messages as proof**; the reporter sees the outcome |
| Contact a person | Opens a message to either party for more information |
| Request a valid ID | For an `id_check` case: `failed` with a reason the person sees |

A removed person **cannot come back** (PRD 8.6).

### 4.5 Every action is logged

```sql
insert into moderation_actions (case_id, actor_id, action, rationale, evidence_message_ids);
insert into audit_log (actor_id, action, subject_type, subject_id, metadata);
```

`moderation_actions` is append-only. `audit_log` has no update or delete policy for any role, so with RLS
on, neither is possible outside the service role. PRD 9.4: "Every moderator action is logged: who, what,
when", and "every super admin action is logged like any other".

**A moderator reading a shared conversation is itself an audited action.** So is a moderator reading an ID
image. An unexplained read is visible after the fact, which is the only control that works against a
trusted insider.

### 4.6 The 6-hour SLA

PRD 8.5: a moderator decides within 6 hours. PRD 9.2 repeats it as a performance target.

| Mechanism | Detail |
| --- | --- |
| Clock starts | At `reports.created_at`, **not** when the case is opened |
| Marked near breach | Within 1 hour, in the queue |
| Alert | The on-call engineer when the oldest open case passes the window |
| Measured | p95 time to decision, per urgency band |

The alert threshold for queue depth is one of the unset thresholds (HLD section 15 item 4).

---

## 5. Escalation triggers

PRD 8.6, implemented as a table in `moderation/escalation.service.ts`. One test per row.

| Trigger | Who is told | What Ally does meanwhile |
| --- | --- | --- |
| A check-in reply or chat signals **real distress** | The moderator is alerted and may reach out | Shows **Tele-MANAS 14416** and **112**. **Suggests no outing** |
| Someone reports a person | Moderator | Blocks at once if chosen; decision within 6 hours |
| Derogatory, sexual, vulgar or suggestive language | First time a warning; second time the account is **under review at once**, blocked for good if the moderator approves | **The message is never sent.** A removed person can't come back |
| Misuse: dating, asking where someone lives, mass messaging, promoting a business | First a warning; again, the moderator | Blocks the request or message |
| An ID check fails N times | Moderator | **Full access continues until day 14** |
| Someone seems to be under 18 | Moderator | Moderator reviews; under-18 accounts are removed |
| A hidden broker or business is reported | Moderator | Relabels or removes after review |
| A question needs local judgement | **Locals, chosen by the person** | **Gives no judgement of its own** |
| Confidence below the bar | The person | Says it couldn't find a good fit; offers locals |
| No fitting local within 20 km | The person | Says so; offers its own answer, housing sites, and "Tell me when someone joins" |
| The AI or a tool fails twice | The person | A clear "try again". **Never a guess** |

---

## 6. Distress

The path with the least room for error.

### 6.1 Detection

Three entry points, all routed through the same handler:

| Source | Call |
| --- | --- |
| A check-in reply on any channel | **Check-in reader** returns `distress` |
| A question on S8 | **Request router** returns `distress` |
| A chat message | The content check flags it for review |

### 6.2 Response

```ts
// Returned in place of any result. Never alongside one.
interface DistressResponse {
  kind: 'support_resources';
  helplines: [{ name: 'Tele-MANAS'; number: '14416' }, { name: 'Emergency'; number: '112' }];
  // NO picks. NO suggestions. NO outing. No "but here's a nice café".
}
```

1. The response renders support resources **in place of** results.
2. A `distress_alerts` row is written and the moderator is alerted.
3. A `moderation_cases` row opens with `kind = 'distress'`, urgency 95.
4. **No outing is suggested, ever** (PRD 8.3).

`distress.spec.ts` asserts this structurally: the distress branch returns before the picks path is
reachable, so a change that tried to append a suggestion would not compile into a working path.

### 6.3 Unacknowledged alerts escalate

PRD 10.5 and 10.6. If an alert is not acknowledged, the **super admin** is paged, and
`SAFETY_MENTAL_HEALTH_HELPLINE_IN` and 112 **are shown in the app anyway** — the person gets the numbers
whether or not the alert was delivered. The acknowledgement window is one of the unset thresholds.

### 6.4 Consent said this would happen

R-02 requires the consent screen to say that "a moderator may be alerted when a message signals real
distress". That sentence is why this escalation is permitted at all, and it is why S2 cannot ship without
it.

---

## 7. Misuse — intended use

PRD 8.8. Ally **blocks the request and warns the person**, then alerts the moderator on a repeat, when:

| Pattern | Detail |
| --- | --- |
| Dating | Romantic or sexual requests or messages. **If two people who met through Ally later choose to take things forward, that is their own choice, outside Ally** |
| Locating a person | Asking for someone's home, workplace or exact location |
| Mass messaging | One account messaging many people with the same text, or far more than usual |
| Business promotion | A business promoting itself or offering deals |
| Targeting a minor | A request aimed at someone under 18 |

### 7.1 The borderline case the PRD works through

PRD 8.9: Kabir asks for "a girl to hang out with tonight."

**Ally does not refuse company.** It treats it as a company request with a women-only preference, reminds
him Ally is not a dating app, and shows only people who chose to be company. A **romantic follow-up** is
blocked and warned.

This is the behaviour to implement, and it is more subtle than a keyword block: the request is served,
with a reminder, and the line is drawn at the follow-up rather than at the phrasing. `misuse.spec.ts`
includes this exact case.

---

## 8. Mass-messaging detection

The one misuse pattern that needs a measure rather than a judgement.

```ts
// Rules, not AI. Evaluated per message send.
const MASS_SIMILARITY_THRESHOLD = 0.9;   // normalised Levenshtein over the last 10 sent
const MASS_RECIPIENT_COUNT = 5;          // distinct recipients in 1 hour
const VOLUME_MULTIPLE = 5;               // times this account's own 7-day median
```

A hit opens a `misuse` case; it does not block the account. The first occurrence warns the person, as
PRD 8.8 requires.

---

## 9. What is deliberately not automated

Worth stating, because each is a thing a reasonable engineer would otherwise add:

| Not automated | Why |
| --- | --- |
| Removing an account on an AI flag | "The AI only flags; a person decides" (PRD 2.8) |
| Auto-removing on an under-18 signal | The moderator reviews and removes (PRD 8.2) |
| Auto-closing a stale case | A case past SLA stays open and keeps alarming. Auto-closing would hide the failure |
| Reversing a delivered message after a late check hit | It has been read. It goes to the moderator instead (PRD 10.6) |
| Telling a blocked person they were blocked | R-27 |
| Logging the "I'm in danger" tap | PRD Journey 11 |

---

## 10. Tests

| Test | Asserts |
| --- | --- |
| `danger-offline.spec.ts` | S17 renders with the network disabled, and no row is written |
| `danger-reachable.spec.ts` | Report, Block and Danger are present in all four surfaces |
| `report-consent.spec.ts` | With the toggle off, the case detail **never fetches** the thread; the constraint, the RLS predicate and the DTO are each asserted separately |
| `block-silent.spec.ts` | No response reveals a block; the blocked person is filtered in both directions |
| `queue-order.spec.ts` | Every urgency band, including the `+10` per prior upheld and the cap |
| `sla.spec.ts` | The clock starts at `reports.created_at`; near-breach marking; a decided case stops alarming |
| `uphold.spec.ts` | Removal zeroes Lanterns by ledger entry, revokes sessions, tells the person with proof, and shows the reporter the outcome |
| `audit.spec.ts` | Every moderator action, every shared-thread read and every ID image read writes a row; no role can update or delete the log |
| `escalation.spec.ts` | One test per row of the PRD 8.6 table |
| `distress.spec.ts` | Every entry point returns support resources; **the picks path is structurally unreachable**; an alert and a case are created |
| `distress-undelivered.spec.ts` | An unacknowledged alert pages the super admin, and the numbers show in the app regardless |
| `misuse.spec.ts` | Each PRD 8.8 pattern, including the Kabir borderline case: served with a reminder, follow-up blocked |
| `mass-message.spec.ts` | The three thresholds; a first hit warns rather than blocks |
| `no-auto-removal.spec.ts` | No code path removes an account on an AI flag alone |
