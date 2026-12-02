# Progress, metrics and surveys

The instruments that measure whether Ally works. The MEP exists to produce these numbers, not to hit
them: PRD 5.1 and 5.2 both say baselines and targets are set after research.

**Location:** `src/backend/src/modules/progress/`, `src/frontend/app/(app)/me/{progress,impact}/`.

---

## 1. The North Star: Settled by day 90

The share of newcomers who say, in an in-app question at day 90, that they feel settled.

### 1.1 Four parts, each 1 to 5

Asked at days **30, 60 and 90**, so progress shows along the way. The wording is fixed and is the PRD's:

| Part | Question |
| --- | --- |
| `finding` | Was it easy to find places and services suited to your needs? |
| `routine` | Do you have places you go to regularly? |
| `company` | Have you found company suited to you? |
| `belonging` | Do you feel comfortable here, that you belong and could stay, rather than lonely? |

They follow the four things every newcomer needs (PRD 2.5), in that order.

### 1.2 How the four combine into "settled" is UNDECIDED

PRD 5.1: "Baseline and target: to be set after the interviews and the test, **along with how the four
answers combine into 'settled'**."

So the system **stores the four scores and does not compute a composite.** No average, no weighted index,
no threshold. A dashboard shows the four distributions side by side. Inventing a formula now would bake
an untested assumption into the product's own definition of success.

```ts
// Deliberately absent until the PM defines it:
// export function settledScore(parts): number
```

### 1.3 Cross-check against behaviour

PRD 5.1 requires the answers to be compared with behaviour, not trusted alone:

| Claim | Behavioural cross-check |
| --- | --- |
| "I have places I go to regularly" | Active `rhythm_slots`, and the monthly "still going?" answers |
| "I have found company" | `requests` of kind `company` that produced a thread, and the follow-up answers |

A gap between the two is a finding, not an error. The dashboard shows both.

---

## 2. NPS

| Instrument | Asked | Scale |
| --- | --- | --- |
| `nps` | **After onboarding** (later, not immediately) and **at day 90** | 0–10, with an optional why |
| `helper_nps` | At 30, 60 and 90 days **after becoming a helper**, inside the impact report | 0–10, optional why |

**Never weekly.** R-31 and PRD 7.2 S18 both say so: "NPS is asked only after onboarding and at day 90,
not weekly."

The onboarding NPS is asked "later, once onboarding is fully done, not straight away"
(PRD Journey 1 step 13), and as an **on-screen tap, not a voice answer**.

Helper NPS exists for its own reason: "the network only grows if helpers bring in other helpers"
(PRD 5.1). It sits beside **Invite another local to help** in the impact report.

---

## 3. The storage model

```sql
survey_responses (user_id, instrument, part, day_index, score, note)

constraint ck_survey__settled_shape
  check (instrument <> 'settled' or (part is not null and score between 1 and 5))
constraint ck_survey__nps_shape
  check (instrument = 'settled' or (part is null and score between 0 and 10))

create unique index uq_survey_responses__one_per_checkpoint
  on survey_responses (user_id, instrument, part, day_index) nulls not distinct;
```

The two check constraints make a malformed response unstorable: a settled answer of 7, or an NPS with a
`part`, is rejected. The unique index means **each question is asked once per checkpoint** — a re-sent
check-in cannot double-count, and a person cannot be asked the day-30 routine question twice.

---

## 4. The L1 funnel

PRD 5.2. Each step is read as a **percentage of people who completed onboarding**, and the steps after
"found answers useful" are **not strictly sequential**: someone can try a suggestion without ever asking
a question.

| Step | Computed from |
| --- | --- |
| Signed up | `users` created |
| Completed onboarding | `profiles.confirmed_at` is not null |
| Asked a question | A `requests` row of kind `ask_locals` reaching `notifying` |
| **Found answers useful** | `thread_outcomes.helped = true`; and **time to first useful answer** |
| Tried a suggestion | `pick_feedback.action = 'went'`, from the 48-hour follow-up |
| First connection | A thread with a message from both sides, within 30 days of `arrived_on` |
| Kept a weekly slot | An active `rhythm_slot`, cross-checked by the monthly "still going?" |
| Referrals and helpers | `invites.accepted_user_id`; newcomers who gained `helper_settings` |

### 4.1 The two that test the riskiest assumption

"Found answers useful" and "time to first useful answer" are the MEP's whole purpose (PRD 1.6). They are
computed **per area**, not city-wide, because a city average hides the failure mode that matters: one
dense area working while the rest are empty.

```sql
select a.name,
       count(*) filter (where t.helped) ::float / nullif(count(*), 0) as useful_rate,
       percentile_cont(0.5) within group (
         order by extract(epoch from t.answered_at - r.created_at)) as median_seconds_to_useful
from requests r
join areas a on a.id = r.area_id
left join threads th on th.request_id = r.id
left join thread_outcomes t on t.thread_id = th.id
where r.kind in ('ask_locals', 'housing')
group by a.name;
```

### 4.2 Baselines and targets are unset, by design

PRD 5.2: "Baselines and targets for all of them are to be set after research." PRD 1.6: "the threshold and
the time window will be decided before the test starts."

Dashboards therefore show **trend and distribution, with no target line.** A target line drawn now would
be fiction, and a red number against a fictional target is worse than no line at all.

---

## 5. Your progress — S18

| Section | Shown |
| --- | --- |
| Weekly | What's done, what's pending, what's next. The in-app version of the weekly WhatsApp check-in |
| Days 30, 60, 90 | The four settled questions as 1–5 taps, **one per card** |
| Day 90 | The NPS question, 0–10, with an optional why |
| The report | Their regular places, people met, and their rhythm |
| Gaps | **A suggestion per gap**: no company yet → Find company; no regular places → Rhythm |
| Once settled | "Would you like to help the next newcomers?" with the roles |
| Invite a friend | Shown here, at a moment the value is clear |

### 5.1 One question per card

R-31 and PRD 7.2 S18: the four questions are "quick taps on a 1 to 5 scale rather than an extra message",
one per card. Not a four-row grid, not a single composite slider. Someone answering on a phone between
things should be able to answer one and stop.

### 5.2 Help continues past day 90

R-31's done-when: "help continues past day 90." The 90-day window is when Ally **measures**, not when it
stops. Help continues **until the person says they are settled**, and only then are they invited to
become a helper, with the roles: answer questions, be company, both, or neither.

**If they decline, they are never surfaced to other newcomers** (PRD Journey 12).

---

## 6. Your impact, for helpers — S19

| Element | Rule |
| --- | --- |
| Cadence | **Weekly or monthly, as the helper chooses** |
| Content | People helped, and how many of them found a place, keep a rhythm, found company, and feel settled |
| Also | Lanterns earned, badge level, a thank-you |
| At 30, 60, 90 days after becoming a helper | The helper NPS question, and **Invite another local to help** |

### 6.1 Totals only. This is a hard rule

R-32's done-when: "No report reveals any individual newcomer."

```sql
-- Aggregates only. No newcomer id, no name, no request text leaves this query.
select count(distinct t.user_id)                                        as people_helped,
       count(distinct t.user_id) filter (where …found_place…)            as found_place,
       count(distinct t.user_id) filter (where …active_rhythm…)          as keep_rhythm,
       count(distinct t.user_id) filter (where …company_thread…)         as found_company,
       count(distinct t.user_id) filter (where …settled_score_high…)     as feel_settled
from thread_outcomes t
join threads th on th.id = t.thread_id
join thread_participants tp on tp.thread_id = th.id and tp.user_id = :helper_id
where t.helped = true;
```

**A minimum cohort size applies.** With fewer than 5 people helped, the report shows the count of people
helped and the Lanterns, and **suppresses the four outcome breakdowns**, because "1 of 1 person you
helped feels settled" identifies that person to their helper.

That rule is not in the PRD. It is the only way to satisfy R-32's done-when at small numbers, which is
exactly the situation at launch, and it is flagged here as an added engineering decision rather than a
requirement read out of the document.

---

## 7. Lanterns and badges

| Rule | Detail |
| --- | --- |
| Earned | **Only** when a newcomer says the help was meaningful. Replying alone earns none |
| One per thread | A partial unique index enforces it |
| Lost | **All of them**, if a report against the person is upheld |
| Shown | On **every** member's profile, newcomers and helpers alike |
| Unlocks | A badge and level; above a level, hosting open plans (Phase 1) |
| **Never** | Discounts or offers. No rewards for inviting |

The name is the point, and belongs in the UI copy: *Lanterns — you lit the way for someone.*

---

## 8. Weekly user calls

PRD 5.2: "at least in the first weeks after launch, a weekly call with a few users to hear complaints and
problems with the app that the numbers don't show."

Not a feature, but it has one engineering consequence worth recording: a **"This is wrong" tap on every
answer and pick** feeds the same review queue (PRD 13.4), and every such tap plus every
moderator-reviewed case **becomes a new test case** (PRD 14.4). The qualitative loop has a code path.

---

## 9. Tests

| Test | Asserts |
| --- | --- |
| `survey-shape.spec.ts` | A settled answer of 7 is rejected; an NPS with a `part` is rejected |
| `survey-once.spec.ts` | Each question is answerable once per checkpoint; a re-sent check-in cannot double-count |
| `no-composite.spec.ts` | No code computes a settled composite score |
| `nps-cadence.spec.ts` | After onboarding and day 90 only; never weekly; the onboarding one is not asked immediately |
| `funnel.spec.ts` | Each L1 step's query; percentages are of completed-onboarding, not of sign-ups |
| `funnel-per-area.spec.ts` | Useful rate and time-to-useful are reported per area |
| `one-question-per-card.spec.ts` | Four cards, answerable independently, partial answers persist |
| `past-90.spec.ts` | Help continues past day 90; the helper invite appears only once the person says they are settled; declining never surfaces them |
| `impact-totals.spec.ts` | No individual newcomer appears in any impact response |
| `impact-small-cohort.spec.ts` | Below 5 people helped, the outcome breakdowns are suppressed |
| `lanterns.spec.ts` | Yes only; one per thread; all lost on an upheld report; shown on every profile |
| `no-rewards.spec.ts` | No invite path grants anything |
