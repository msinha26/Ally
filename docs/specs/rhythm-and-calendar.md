# Rhythm and the calendar

Regular places in the week. This is the **routine** part of "Settled by day 90" (PRD Journey 8), and
"familiarity before novelty" is one of the brief's principles Ally is measured against.

**Location:** `src/backend/src/modules/rhythm/`, `src/frontend/app/(app)/rhythm/`.

---

## 1. How a slot comes to exist

A slot is never created by Ally on its own. The path is always: a place was suggested, the person tried
it, they liked it, and **they said yes** to making it regular.

```
Ally suggests a place (S7 / S8)
  → person tries it
  → in a check-in: "Did you like Café X?"            ← Journey 8 step 1
  → yes
  → "Would you like to go there regularly? Shall I set it up?"
  → person picks a day and time                      ← THEY choose, not Ally
  → slot created in S14
  → "Shall I add it to your Google Calendar?"        ← a SEPARATE yes
```

A `like` on S9 also offers "Add it to your rhythm?" directly (PRD 7.4's note on undrawn links).

**Two separate consents.** Creating the slot is one yes. Writing to the calendar is another. Granting the
first never implies the second (PRD 8.7).

---

## 2. The slot

```sql
rhythm_slots (
  user_id, google_place_id, title, weekday, start_time, end_time,
  companion_user_id, companion_consent_at,
  calendar_event_id, calendar_consent_at,
  active, last_still_going_at
)
```

Four constraints carry product rules:

```sql
constraint ck_rhythm__companion_consented
  check (companion_user_id is null or companion_consent_at is not null)
constraint ck_rhythm__calendar_consented
  check (calendar_event_id is null or calendar_consent_at is not null)
constraint ck_rhythm__time_order      check (end_time > start_time)
constraint ck_rhythm__companion_not_self
  check (companion_user_id is null or companion_user_id <> user_id)
```

The first two mean a shared slot or a calendar event **cannot exist** without its recorded consent. Not
"should not": cannot.

---

## 3. Google Calendar

### 3.1 Scope and timing

| | |
| --- | --- |
| Scope | `https://www.googleapis.com/auth/calendar.events` |
| Requested | **Not at sign-in.** Only when the person first asks for a calendar slot |
| Reads | **Nothing.** PRD 10.3: "Reads nothing from the calendar" |
| Writes | One repeating event per slot, after the yes |

Requesting the calendar scope during sign-in would be the convenient implementation and the wrong one:
most people never use this feature, and asking for calendar access to sign up is exactly the pattern
PRD 8.7 is drawn against.

### 3.2 The write

```ts
// Weekly recurring, IST, with a reminder before.
{
  summary: slot.title,
  start: { dateTime, timeZone: 'Asia/Kolkata' },
  end:   { dateTime, timeZone: 'Asia/Kolkata' },
  recurrence: ['RRULE:FREQ=WEEKLY'],
  reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] },
  // No attendees. Ally never invites anyone on someone's behalf.
}
```

`calendar_event_id` is stored so an edit or a removal propagates. Removing a slot deletes the event.

### 3.3 Token handling

Refresh tokens are encrypted at rest with `GOOGLE_TOKEN_ENCRYPTION_KEY`, separate from the database's own
encryption. Revoking the connection in S15 deletes the token **and** leaves existing calendar events in
place, because they are the person's events now, not Ally's.

### 3.4 Degraded

If the calendar write fails, the slot still exists in S14 and the WhatsApp reminder still fires. The
calendar is an optional convenience, which is why PRD 5.3 rates it P0 but notes "optional, because
WhatsApp reminders work without it".

### 3.5 The calendar flow, as implemented (MEP frontend)

The whole of section 3 exists in this build, behind the same key pair as sign-in:

| | |
| --- | --- |
| LIVE when | `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are both set. Without them the per-slot button downloads the slot as a real `.ics` calendar file (`slotIcs` — section 3.2's repeat, IST times and 60-minute reminder, so opening it adds the rhythm to any calendar); nothing is sent anywhere, and no event id is recorded. |
| Scope | `calendar.events`, requested from `lib/google-calendar.ts` only. The sign-in module (`lib/google-oauth.ts`) has no way to reach it, and `google-calendar.test.ts` asserts the sign-in URL never carries it. |
| Consent screen | `access_type=offline` + `prompt=consent`, so a refresh token comes back even on a re-grant. |
| Reads | **None.** The only verbs are POST (create one event) and DELETE (an event Ally itself created). There is no GET against `www.googleapis.com` in the module, and a test asserts that over every request a write issues. |
| The write | `weeklyEventBody` builds exactly section 3.2's body: the slot title, the next matching weekday in `Asia/Kolkata`, `RRULE:FREQ=WEEKLY`, one popup reminder 60 minutes before, and **no attendees** — each property asserted by its own test. |
| The token | The refresh token is encrypted at rest with AES-256-GCM under `GOOGLE_TOKEN_ENCRYPTION_KEY` (in this build a random in-process key stands in when the env key is unset; a restart clears it with the store), keyed to the person in the store — never in a cookie, never in a response. |
| The pending slot | Rides in the OAuth state itself (`encodeCalendarState`), so the callback can write to the slot the person tapped and no other, and a state that does not verify never reaches a write. |
| Degraded | A failure at any step lands back on `/rhythm?calendar=failed` with the slot untouched: still active, reminder only. The connection, once granted, is recorded even if the event write fails (3.4). |
| Revocation | `/me` → Disconnect deletes the token (`revokeCalendarGrant`) and leaves existing events in place. The slots survive, marked "Reminder only". |
| Removing a slot | `removeFromCalendarAction` deletes the event on Google first, best-effort, and never blocks the removal: a stub event id never reaches the outside world, and a failed delete does not hold the person's slot hostage. |

Two screens reach the grant: the per-slot "Add to Google Calendar" on S14 (the tap is the ask; the
slot rides in the state) and "Connect Google Calendar" on `/me` (grant only; the first event write
waits for a slot tap). Sign-in never does.

---

## 4. Reminders

| Reminder | Source | Cadence |
| --- | --- | --- |
| Before each slot | WhatsApp, template `WHATSAPP_TEMPLATE_RHYTHM_REMINDER` | Each occurrence, e.g. "Café X at 4 pm today." |
| Before each slot | Google Calendar's own popup | Each occurrence, if connected |
| "Still going to Café X on Fridays?" | **Inside the weekly check-in**, monthly | Monthly |

### 4.1 No per-slot follow-up. This is a requirement, not a preference

PRD Journey 8, and R-25's done-when: "no per-slot 'did you go?' is sent."

> Once a slot is in the Rhythm tab, Ally doesn't ask "Did you go?" each time. Follow-ups are only for
> places suggested for the first time, so Ally knows whether to add them to the rhythm or drop them.

The distinction:

| Situation | Followed up? |
| --- | --- |
| A place suggested for the first time | **Yes**, at 48 hours: "Did you go to X? How was it?" |
| A place already in the rhythm | **No**, ever. Only the monthly "still going?" |

Adding a per-slot check would turn the feature that is meant to build a routine into the thing that makes
the routine feel surveilled.

---

## 5. Shared slots

PRD Journey 9 and R-26. The sequence is strict.

```
Two people met through Find company
  → in the weekly check-in, EACH is asked:
      was the conversation cordial?
      did you go out together?
      would you like to hear from this person again?
      would you like to meet regularly?
  → ONLY IF BOTH say yes to meeting regularly:
      each is asked how often (weekly, monthly, …)
  → if they agree:        Ally proposes a date, writes a slot to BOTH rhythms,
                          writes to BOTH calendars where connected,
                          and both get a reminder
  → if they differ:       Ally suggests a middle ground
                          ("She says every 3 weeks, you say monthly; would either work?")
  → if they still differ: NOTHING is created. They coordinate themselves.
```

**"Nothing is created" is the specified outcome**, not a fallback to one person's preference. The
`companion_consent_at` constraint makes a one-sided shared slot impossible to persist.

### 5.1 Which connections get the "meet again" question

Only those made **for company**. PRD Journey 9: "Connections made to get information, such as asking
about groceries or flats, are one-off: Ally only asks whether the person helped."

| Thread kind | Asked |
| --- | --- |
| `company` | The full four-question follow-up |
| `locals`, `housing` | **Only** "Did this help you?" |

### 5.2 Ally cannot see plans made outside the app

Stated in the PRD and worth encoding as an expectation: "Ally can't see plans made outside the app, so it
learns what happened only from these questions, asked once." There is no attendance tracking, no
location check-in, and no second ask.

---

## 6. What counts toward the routine metric

PRD Journey 8: "A slot counts as part of the newcomer's rhythm while it is active: not removed from the
Rhythm tab or the calendar, and the newcomer hasn't said they've stopped going."

```sql
-- "Kept a weekly slot", the L1 funnel metric
select count(*) from rhythm_slots where user_id = :id and active = true;
```

`active` goes false on: removal in S14, deletion of the calendar event, or a "no" to the monthly "still
going?". Nothing else. In particular, **a quiet week does not deactivate a slot**, because Ally has no
way to know whether they went.

---

## 7. S14

| Element | Detail |
| --- | --- |
| Slots | "Friday 4 to 6 pm · Café X" |
| With whom | Shown for a companion slot |
| Calendar | Whether Google Calendar is connected |
| Actions | Add a slot (from a liked place) · Edit · Remove · Connect Google Calendar |
| Empty | "Places you like can become regular ones. Like a place in For you to start." |

The empty state **points at the mechanism**. A slot cannot be created from nothing: it comes from a place
the person liked, which is what makes the rhythm theirs rather than Ally's.

---

## 8. Tests

| Test | Asserts |
| --- | --- |
| `slot-consent.spec.ts` | A slot requires the person's yes; it is never created from a `like` alone |
| `calendar-consent.spec.ts` | `calendar_event_id` without `calendar_consent_at` is rejected by the database |
| `calendar-scope-timing.spec.ts` | The calendar scope is **not** requested at sign-in |
| `calendar-read-never.spec.ts` | No code path reads from Google Calendar |
| `no-per-slot-followup.spec.ts` | No job or message asks "did you go?" for a slot; the 48-hour prompt fires only for a first-time suggestion |
| `still-going.spec.ts` | Monthly, inside the weekly check-in, never as its own send |
| `shared-slot-both.spec.ts` | One-sided consent is rejected; a disagreement creates **nothing** |
| `shared-slot-middle.spec.ts` | A frequency mismatch proposes a middle ground before giving up |
| `followup-kind.spec.ts` | A `locals` or `housing` thread never gets the "meet again" question |
| `active-definition.spec.ts` | A quiet week does not deactivate a slot; removal, calendar deletion and a "no" do |
| `calendar-degraded.spec.ts` | A failed calendar write leaves the slot and the WhatsApp reminder working |
| `revoke-keeps-events.spec.ts` | Revoking the connection deletes the token and leaves existing events |
