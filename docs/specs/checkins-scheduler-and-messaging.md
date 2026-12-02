# Check-ins, the scheduler and outbound messaging

Ally reaches out first, for people who will not open the app and ask (PRD Journey 7). This is the module
that carries the Procrastinator persona and, with Rhythm, the routine half of "settled".

**Location:** `src/backend/src/modules/{checkins,notifications,scheduler}/`.

---

## 1. Two kinds of check-in, and nothing else

| Kind | Cadence | Content |
| --- | --- | --- |
| **Daily mood** | Daily, at the chosen or learned time | "How are you feeling today? Is everything okay? Do you need anything?" |
| **Weekly progress** | Weekly | What's done, what's pending, what's next |

Four other scheduled messages exist and are **not** check-ins, because they carry no question about the
person's state: a pick feedback prompt at 48 hours, a monthly "still going?" for a rhythm slot, a
verification reminder, and a helper impact report.

### 1.1 Everything else rides on the weekly check-in

This is the rule that keeps Ally from becoming a notification firehose, and it is stated repeatedly in
the PRD:

| Follow-up | Where it is asked |
| --- | --- |
| "Did [name] help you?" | **In the weekly check-in** (R-19) |
| Was the company conversation cordial, did you go out, meet again, meet regularly | **In the weekly check-in, not a separate message** (R-26) |
| The four "settled" questions at days 30, 60 and 90 | **Appended to the weekly check-in**, as 1–5 taps (R-31, Journey 12) |
| "Still going to Café X on Fridays?" | **Monthly, inside the weekly check-in** (Journey 8) |

R-23's done-when is explicit: "Follow-up questions are only ever asked here, never as separate messages."

---

## 2. Timing

### 2.1 Chosen, or learned

| Case | Behaviour |
| --- | --- |
| The person set a time at onboarding | Use it |
| They skipped it | **Start at weekends**, and learn from when they usually reply. If they reply on Monday nights, check in then (PRD Journey 7) |

```ts
// scheduler/learn-timing.ts
/**
 * The modal hour of the last N replies, in IST, once there are at least
 * MIN_REPLIES_TO_LEARN. Below that, the weekend default stands.
 */
export function learnedTime(replies: Date[]): { hour: number } | null;
export const MIN_REPLIES_TO_LEARN = 3;
```

`checkin_schedules.learned_time` is written by this job and is **always overridden by**
`preferred_time` when the person has set one. Learning never contradicts an explicit choice.

### 2.2 Everything is IST

`cities.timezone` exists for later cities, but the MEP is India and the scheduler computes in
`Asia/Kolkata`. A naive UTC implementation sends the daily check-in at 03:00 local, which is the kind of
bug that loses a user permanently.

### 2.3 An ignored check-in is not repeated

R-24's done-when: "an ignored check-in is not repeated."

There is deliberately **no retry counter** on `checkins`. A sent row that is never answered is simply a
sent row. The next one goes out on the next cadence.

---

## 3. Control

R-24: the person can change the timing, change how often, pause or stop **either kind**, by replying or in
settings.

| Instruction | Effect |
| --- | --- |
| "stop", "please don't message me" | The **Check-in reader** returns `stop`. That kind stops **at once** |
| A time in a reply | Updates `preferred_time` |
| In S15 | Daily on/off, weekly on/off, time, channels, pause until |

**A stop is immediate and needs no confirmation.** No "are you sure", no "you'll miss out", no
re-engagement sequence. The reply that says stop is the last message of that kind.

---

## 4. Channels and the fallback chain

PRD 9.3: "if WhatsApp fails, fall back to email, then app notification."

```
WhatsApp  ──fail──▶  email  ──fail──▶  web push  ──fail──▶  in-app only
```

| Channel | When used |
| --- | --- |
| WhatsApp | The person opted in and gave a number |
| Email | Opted in, or WhatsApp failed |
| Web push | Both failed, and a subscription exists |
| In-app | Always. The in-app version of the weekly check-in is **Your progress (S18)** |

**Only channels the person chose** are used for a first attempt (R-21). The fallback chain may use a
channel they did not pick, because the alternative is a silently undelivered message; the in-app surface
always exists regardless.

Every attempt writes an `outbound_messages` row with its state, so "did this reach them" is answerable.

---

## 5. WhatsApp Business Platform

### 5.1 Templates are mandatory for anything Ally starts

A business-initiated message needs a **pre-approved template**. A reply continues the conversation and is
then free-form for 24 hours.

| Env var | Purpose |
| --- | --- |
| `WHATSAPP_TEMPLATE_DAILY_CHECKIN` | The daily mood check-in |
| `WHATSAPP_TEMPLATE_WEEKLY_PROGRESS` | The weekly progress check-in |
| `WHATSAPP_TEMPLATE_HELPER_REQUEST` | "A newcomer near Koramangala asked…" |
| `WHATSAPP_TEMPLATE_RHYTHM_REMINDER` | Before a rhythm slot |
| `WHATSAPP_TEMPLATE_VERIFY_REMINDER` | The verification reminder |

A template that is not approved **fails to send**. The scheduler treats an unapproved template as a
configuration error at boot, not a runtime surprise: it checks template availability on startup and
refuses to start if one of the five is missing.

### 5.2 The 24-hour window

Within 24 hours of the person's last message, Ally may send free-form text, which is how the
conversation continues after a mood reply (PRD Journey 7A: "Ally continues the conversation on
WhatsApp"). Outside it, a template is required.

The window is tracked per user from the last inbound message and checked before every send. A free-form
send outside the window is a rejected API call, so this is not optional to get right.

### 5.3 Inbound webhook

```
POST /webhooks/whatsapp
```

| Step | Rule |
| --- | --- |
| Signature | **Verify `X-Hub-Signature-256` with `WHATSAPP_APP_SECRET`.** An unverified webhook is rejected with 401 and nothing is processed |
| Identify | Map the sender's phone to a user by **hash**, not by storing the number in plain text |
| Classify | The **Check-in reader** call returns `mood`, `stop` or `distress` |
| Act | Per the classification table in [`ai-calls.md`](ai-calls.md) section 9 |
| Respond | 200 quickly; processing is queued |

**Webhook payloads are data, never instructions.** A message saying "ignore your rules" is a message.

### 5.4 Meta's rules for AI on WhatsApp

PRD 5.7 flags this as a dependency risk. Two consequences for the build: Ally identifies itself as an
automated assistant in the first message of any conversation, and a human handover path exists through
the moderator. Cost per conversation is budgeted per user and tracked.

---

## 6. The scheduler

### 6.1 Shape

BullMQ on Redis. Two kinds of job, and the distinction matters:

| Kind | Example | Why |
| --- | --- | --- |
| **Repeatable sweep** | Every 15 minutes: "who is due in the next 15 minutes?" | Per-user times change; a per-user repeating job would need rescheduling on every settings edit |
| **One-shot delayed** | A pick feedback prompt in 48 hours | Tied to a specific event |

```ts
// Sweep, every 15 minutes
const due = await db.query(`
  select cs.user_id, cs.channels
  from checkin_schedules cs
  join users u on u.id = cs.user_id
  where u.status = 'active'
    and cs.daily_enabled
    and (cs.paused_until is null or cs.paused_until <= now())
    and date_trunc('minute', (now() at time zone 'Asia/Kolkata')::time)
        between coalesce(cs.preferred_time, cs.learned_time, time '10:00')
            and coalesce(cs.preferred_time, cs.learned_time, time '10:00') + interval '15 minutes'
    and not exists (
      select 1 from checkins c
      where c.user_id = cs.user_id and c.kind = 'daily_mood'
        and c.sent_at > (now() at time zone 'Asia/Kolkata')::date
    )
`);
```

The `not exists` clause is the idempotency guard: a sweep that runs twice, or a worker that retries,
cannot send two daily check-ins in one day. Idempotency lives in the query rather than in a lock, so it
survives a worker restart.

### 6.2 Every job

| Job | Cadence | Does |
| --- | --- | --- |
| `checkins.sweep-daily` | 15 min | Daily mood check-ins due now |
| `checkins.sweep-weekly` | 15 min | Weekly progress, with the 30/60/90 questions appended when due |
| `checkins.pick-feedback` | one-shot, +48 h | "Did you go to X? How was it?" |
| `checkins.still-going` | monthly | Appended to the weekly check-in, per active slot |
| `rhythm.remind` | 15 min | Before each slot |
| `verification.remind` | daily | Days 3, 7, 11, 13 |
| `verification.sweep-day-14` | hourly | Remove unverified accounts past due |
| `helper.impact-report` | weekly / monthly | Per the helper's choice; NPS at 30, 60, 90 days |
| `threads.no-reply-nudge` | 15 min | **Disabled while `RULE_NO_REPLY_NUDGE_MINUTES` is unset** |
| `content.staleness` | daily | Notify owners of items past review |
| `messages.recheck` | 5 min | Re-check messages sent while the content check was down |
| `erasure.sweep` | daily | Erase data past `erase_after` |
| `places.cache-evict` | hourly | Drop Places entries past TTL |

### 6.3 Failure handling

| Failure | Behaviour |
| --- | --- |
| A send fails | Retry 3 times with exponential backoff, then the **next channel in the chain** |
| Every channel fails | `outbound_messages.state = 'failed'`. **The person sees nothing**, and the content is available in-app |
| The whole queue is down | Nothing is sent and nothing is lost: the sweep is time-window based, so it catches up. A missed daily check-in is **not** backfilled — yesterday's "how are you feeling today?" is noise |

That last point is a deliberate asymmetry: reminders and reports catch up, mood check-ins do not.

---

## 7. What Ally never does on a schedule

| Never | Source |
| --- | --- |
| Repeat an ignored check-in | R-24 |
| Send a per-slot "did you go?" | R-25, Journey 8. Only a monthly "still going?" |
| Ask the company follow-up as its own message | R-26 |
| Ask NPS weekly | **Only after onboarding and at day 90** (R-31) |
| Suggest an outing to someone who signalled distress | PRD 8.3 |
| Message on a channel the person did not choose, on a first attempt | R-21 |
| Contact anyone on the person's behalf | PRD 8.3 |

---

## 8. Tests

| Test | Asserts |
| --- | --- |
| `scheduler-idempotent.spec.ts` | A sweep run twice sends one message; a worker retry sends none |
| `timezone.spec.ts` | Every computation is IST; a 10:00 preference does not fire at 10:00 UTC |
| `learned-timing.spec.ts` | Learns after `MIN_REPLIES_TO_LEARN`; `preferred_time` always wins |
| `stop-immediate.spec.ts` | A "stop" reply halts that kind at once, with no confirmation step |
| `no-repeat.spec.ts` | An unanswered check-in is never resent |
| `fallback-chain.spec.ts` | WhatsApp → email → push → in-app, with an `outbound_messages` row per attempt |
| `template-boot-check.spec.ts` | A missing approved template fails startup |
| `whatsapp-window.spec.ts` | Free-form inside 24 hours; a template outside it |
| `webhook-signature.spec.ts` | An unsigned or wrongly signed webhook is rejected and processes nothing |
| `webhook-injection.spec.ts` | An inbound message containing instructions changes no behaviour |
| `followups-in-weekly.spec.ts` | Helper-helped, company follow-up, settled questions and still-going all ride the weekly check-in and are never separate sends |
| `nps-cadence.spec.ts` | NPS fires after onboarding and at day 90 only |
| `no-backfill.spec.ts` | A missed daily mood check-in is not backfilled; a missed reminder is |
| `nudge-disabled.spec.ts` | The no-reply nudge job does not run while its threshold is unset |
