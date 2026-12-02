# Onboarding and profile

The full question catalogue, how answers become a profile, and how the profile keeps learning.

**Why it is required.** PRD Journey 1 step 8: onboarding "is required, because Ally can't help without
it". The Ask bar and For-you do not appear on Home until it is done (S3). Four things keep people from
dropping out, and all four are requirements, not niceties: essentials first, every question skippable
**except the four in section 0.1**, a progress bar, and save-and-finish-later.

**Location:** `src/frontend/features/onboarding/`, `src/backend/src/modules/{onboarding,profile}/`.

---

## 0. Two changes to the flow, decided after the PRD

Both are PM decisions taken while reviewing the built screen. They are recorded
here because the PRD has not caught up yet, and the next person should not read
them as defects.

### 0.1 Five questions are now mandatory, which diverges from R-03

R-03 says "every question skippable". These five cannot be skipped:

| Question | Why Ally cannot work without it |
| --- | --- |
| What should we call you? | Every screen addresses the person by name |
| Are you new to the city? | Branches the whole flow, the plan, and whether they are asked to help |
| Where did you move from? | Only for someone new. Shapes the plan, and whether formalities apply |
| When did you arrive? | The day count, the 30/60/90 clock and the North Star all run from it |
| Tell us something about yourself | Every suggestion is ranked against it. Without it Ally is a popularity list |

The drop-out risk R-03 was guarding against is carried three ways: the
mandatory set stays at five, all five come first, and the fifth is the question
that removes the most later work, so answering it well shortens everything
after it. "Save and finish later" still works on a mandatory
question: pausing is not skipping.

**The PRD needs updating.** Until it is, R-03's done-when and this flow
disagree, and this file is the one that matches the code.

### 0.2 One rich answer replaces up to seven questions

"Tell us something about yourself" moves to question 3, immediately after the
mandatory basics, and its prompt now tells the person what to cover. Every
later question about their week, their food or how they meet people is asked
**only if that answer did not already cover it**.

Someone who writes a full paragraph answers seven questions at once and never
sees them. Ally then says so, naming what it skipped, so the shorter flow is
legible rather than just mysteriously short.

Coverage detection is `src/frontend/lib/coverage.ts`. In production this is the
Profile builder call extracting fields from the person's own words
([`ai-calls.md`](ai-calls.md) section 4); in the current build it is a
deterministic keyword pass with the same contract. **The bias is towards
asking**: a missed match costs one extra question, a false match loses
information Ally then never has.

| Topic | Question skipped when covered |
| --- | --- |
| `weekdays` | What do your weekdays look like? |
| `weekends` | How do you like to spend a weekend? |
| `free_time` | What would you do with a free evening? |
| `hopes` | What are you hoping for in this city? |
| `food_veg` | Vegetarian, or not? |
| `food_drink` | Coffee or tea, and how do you take it? |
| `meeting_people` | How easily do you talk to new people? |

### 0.3 Smaller changes in the same pass

| Change | Was | Now |
| --- | --- | --- |
| New or settled | Question 5, phrased as a pair of alternatives | **Question 2**, phrased "Are you new to the city?" |
| Where did you move from | Asked of everyone | Only someone new, and mandatory |
| When did you arrive | One set of options | Asked of everyone; the options differ, because "this week" is a strange answer after five years |
| Why did you move | "Something else" accepted bare | "Something else" **requires** a written reason before Next is enabled |
| How easily do you talk to new people | A 1-to-5 scale | **Four labels.** A number here means nothing to the person answering it |
| Absolute nos | "Anything that's an absolute no?" | "Anything you dislike and would never want Ally to suggest?", with examples. The stored key is unchanged, so the hard filter is unaffected |

Tested in `tests/unit/onboarding.test.ts`, 42 assertions covering the ordering,
the mandatory set, both branches, and the coverage rule.

---

## 1. The question catalogue

One question per screen (S4). `key` is `onboarding_answers.question_key` and is stable forever:
renaming one orphans every stored answer.

> **Section 0 supersedes the ordering below**, and supersedes the individual rows it names. The order
> the code actually uses is `src/frontend/lib/onboarding.ts`, which is the tested source of truth, and
> the table here is the full catalogue rather than the running sequence.

**Essentials first** means the `essential` group is asked before anything else, so a person who abandons
midway has still given Ally enough to be useful.

### Group 1: essentials

| # | key | Question | Type | Notes |
| --- | --- | --- | --- | --- |
| 1 | `name` | What should we call you? | text | **Pre-filled from Google when available**, and then skipped |
| 3 | `moved_from` | Where did you move from? | text | **Mandatory**, and only for someone new |
| 3 | `moved_to_city` | Which city have you moved to? | city picker | From `cities` where `live = true` |
| 4 | `arrived_on` | When did you arrive? | choice | **Mandatory.** Asked of everyone; the options differ for someone settled. Drives the day count and the 30/60/90 clock |
| 2 | `is_new` | Are you new to the city? | choice | **Mandatory, and asked second** (section 0.1). Branches the whole flow |
| 6 | `looking_for` | What are you looking for right now? | long text | Voice-friendly. The person is taken here at the end |
| 7 | `has_place` | Have you found a place to stay yet? | choice | yes / not yet / staying temporarily |
| 8 | `anchor_address` | Where's your office or college? | area picker | Autocomplete limited to the chosen city and to neighbourhoods |
| 9 | `home_area` | Which area are you staying in? | area picker + "Find my location" | **"Not sure yet" is a valid answer and stores null**, not a sentinel |

### Group 2: situation

| # | key | Question | Type |
| --- | --- | --- | --- |
| 10 | `moved_reason` | Why did you move? | choice: job / transfer / studies / something else. **"Something else" requires a written reason** |
| 11 | `stay_length` | Is this long term or short term? | choice: long / short / not sure |
| 12 | `moved_with` | Who did you move with? | choice: on my own / with family / family joining later |
| 13 | `from_abroad` | Have you moved from another country? | boolean. **Puts formalities first in the plan** |

### Group 3: you

| # | key | Question | Type | Notes |
| --- | --- | --- | --- | --- |
| 14 | `about_you` | Tell us something about yourself | long text | **Asked third** (section 0.2). Voice-friendly, and its prompt lists what to cover. Whatever it covers suppresses the questions below |
| 15 | `weekdays` | What do your weekdays look like? | long text | Skipped if `about_you` covered it |
| 16 | `weekends` | How do you like to spend a weekend? | long text | Skipped if `about_you` covered it |
| 17 | `free_time` | What would you do with a free evening? | long text | Skipped if `about_you` covered it |
| 18 | `hopes` | What are you hoping for in this city? | long text | Skipped if `about_you` covered it |
| 19 | `meeting_people` | How easily do you talk to new people? | choice | **Four labels, not a 1–5 scale** (section 0.3). Skipped if `about_you` covered it |
| 20 | `mixes_ages` | Do you mix across age groups? | boolean | |
| 21 | `food_veg` | Vegetarian, or not? | choice | Skipped if `about_you` covered it |
| 22 | `food_drink` | Coffee or tea, and how do you take it? | text | Skipped if `about_you` covered it |
| 23 | `absolute_nos` | Anything you dislike and would never want Ally to suggest? | tag input | e.g. never a mall, never a crowded bar, never a big ticketed event. **A hard filter, not a preference** |

### Group 4: housing, asked only when `has_place` is not yes

| # | key | Question | Type |
| --- | --- | --- | --- |
| 24 | `housing_near_work` | Near the office, or is distance fine? | choice |
| 25 | `housing_green` | Green and quiet, or busy and central? | choice |
| 26 | `housing_dwelling` | Standalone house, apartment, or PG? | choice |
| 27 | `housing_budget` | What's your likely budget? | money |

### Group 5: private, shown once and never again

| # | key | Question | Type | Notes |
| --- | --- | --- | --- | --- |
| 28 | `gender` | Gender | choice | **Stored in `private_attributes`. Never shown to anyone, ever.** The screen says so, in the words "Private, never shown" |
| 29 | `age_band` | Age group | choice | Same |

The screen for these two carries the privacy statement above the inputs, not below. They are collected
because the women-only option in matching needs them, and for nothing else.

### Group 6: preferences

| # | key | Question | Type | Notes |
| --- | --- | --- | --- | --- |
| 30 | `open_to_people` | Would you be open to connecting with new people? | boolean | |
| 31 | `wants_reminders` | Would you like reminders from time to time? | boolean | **No means no reminders.** Not "fewer" |
| 32 | `usual_spend` | What do you usually spend on a coffee or a meal out? | money | A **default**, not a limit. Changeable per request |
| 33 | `checkin_time` | When should we reach out to check in? | time + days | **Skippable.** If skipped, the scheduler starts at weekends and learns from reply times |
| 34 | `checkin_channels` | How should we reach you? | multi-choice: WhatsApp / email / both | WhatsApp needs a number, asked here |
| 35 | `suggestion_frequency` | How often would you like suggestions? | choice | |
| 36 | `languages` | Which languages are you comfortable in? | repeater | Per language: speak, write, and a level of basic / conversational / fluent. **Shown on the profile**, so others can ask for someone who speaks their language |

### Group 7: helping, asked of everyone

| # | key | Question | Type | Notes |
| --- | --- | --- | --- | --- |
| 37 | `helper_role` | Would you be open to being reached by newcomers? | choice: answer questions / be company / both / neither | A settled person answers for now; a newcomer answers for once they feel settled |
| 38 | `helper_areas` | Which areas do you know well? | area multi-select | Only if not `neither` |
| 39 | `helper_topics` | What can you help with? | tag multi-select | |
| 40 | `helper_hours` | When are you happy to be reached? | schedule | |
| 41 | `helper_channels` | How should we reach you about requests? | multi-choice | app / WhatsApp / email |
| 42 | `helper_weekly_limit` | How many requests a week will you take? | number or "any" | **NO DEFAULT** (R-33). "Any" stores null, which is not zero |
| 43 | `is_broker_business` | Are you a broker, or do you run a business? | choice: no / broker / business | **Always labelled if yes** (R-30) |

### After the profile is created

| key | Question | When |
| --- | --- | --- |
| `nps_onboarding` | How likely are you to recommend Ally to someone moving to a new city? | **Later, not straight away**, and as an on-screen tap, never a voice answer (PRD Journey 1 step 13) |

---

## 2. Behaviour on S4

| Behaviour | Rule |
| --- | --- |
| One question per screen | Never a long form |
| Progress bar | Questions answered or skipped over the total **applicable** count, so the housing branch does not make the bar jump |
| Voice | A mic on every long-text question. The transcript is shown as **editable text before it is sent** |
| Skip | **Every question is skippable** (R-03), including the essentials. A skip writes `skipped = true`, which is different from an empty answer |
| Save and finish later | Returns to S3. Resuming opens **the same question**, not the start |
| Back | Returns to the previous applicable question |
| Autosave | Every answer is saved as it is given, not at the end |

**States** (PRD 7.2 S4): listening; "Couldn't catch that. Type instead?"; saved and resumed where they
left off.

### Branching

| Condition | Effect |
| --- | --- |
| `member_kind = 'settled'` | Skip group 4 (housing) and `arrived_on`. Ask how long they have lived in the city instead |
| `has_place = 'yes'` | Skip group 4 |
| `stay_length = 'short'` | Skip group 4. **Suppresses the housing card on Home and the housing group in the plan** |
| `helper_role = 'neither'` | Skip questions 38 to 42. **They are never surfaced to other newcomers** |
| `from_abroad = true` | Formalities move to the top of the settle-in plan |

---

## 3. Profile synthesis

`POST /onboarding/complete` runs the **Profile builder** call. See
[`ai-calls.md`](ai-calls.md) section 4 for the output schema.

**It writes nothing.** It returns a draft, and S5 renders it.

### S5: check your profile

| Element | Rule |
| --- | --- |
| The full private profile, in Ally's words | Every line editable |
| The short public summary | Shown as a draft, with a switch that is **off** |
| "Looks right" | Creates the profile. `users.status` becomes `active` |
| "Show this summary to others" | A separate action. Until taken, `visible` stays false and the database refuses otherwise |
| Done | Takes the person to **what they said they were looking for** (`looking_for`), else S7 |

The database enforces the consent, not just the UI:

```sql
constraint ck_public_summary__agreed_before_visible
  check (visible = false or agreed_at is not null)
```

### What the public summary may contain

| Allowed | Never |
| --- | --- |
| Display name, photo | Gender, age band |
| Verified state, broker or business label | Phone, email, exact location |
| Lanterns and badge | Home address, workplace name |
| Time in the city | Absolute-nos (their own business) |
| Languages with level | Budget |
| Areas known, interests, topics | Anything from `private_attributes` |

---

## 4. "How Ally sees you" — S15

Everything Ally knows, and every control, in one screen (R-07).

| Section | Contents | Editable |
| --- | --- | --- |
| Your profile | The private summary and the structured fields | ✓ |
| What Ally has learned | `profile_learnings` rows, e.g. "You prefer quiet cafés" | **Each line individually correctable or removable** |
| What others see | The public summary and its visibility switch | ✓ |
| Verification | State, days left, upload | → S6 |
| Basics | Usual budget, area, office or college | ✓ |
| Connecting | Open to new people, or not | ✓ |
| Check-ins | Daily and weekly on or off, timing, channels | ✓ |
| Connections | Google Calendar, WhatsApp | ✓, revocable |
| Helping | Role, areas, topics, languages, hours, channels, weekly limit, pause | ✓ |
| Private | Gender and age group, marked **"Private, never shown"** | ✓ |
| Links | My reports → S16, Your progress → S18, Your impact → S19 | |
| Delete my account and data | Asks to confirm | |

**Gender and age appear only here**, in the owner's own view, with that label. They appear in no other
view in the product, including every moderator view.

---

## 5. The learning loop

How suggestions get more personal, without training a model on anyone (PRD 10.2, 9.5).

### 5.1 What writes a learning

| Signal | Source | Written as |
| --- | --- | --- |
| `not_for_me` with a reason | S9, S7 | "Finds places too far" / "too loud" / "too costly" |
| `like`, `save`, `went` | S7, S9 | "Likes quiet cafés with seating to work" |
| A place review or flag | S9 | "Flagged a place as unsafe at night" |
| "Did this help you?" yes or no | Thread collapse, weekly check-in | Feeds the helper's Lanterns, not a learning |
| A check-in mood reply | WhatsApp, email, app | "Often low on Sunday evenings" |
| A rhythm slot kept or dropped | S14 | "Keeps a Friday evening café slot" |

### 5.2 Two different timescales

**Within the same request:** a `not_for_me` reason goes into the **next Picks writer call immediately**,
so the new list leaves that place out. This is a direct input, not a stored learning.

**Across requests:** everything is written to `profile_learnings` and read on every subsequent Answer
writer and Picks writer call.

### 5.3 The constraint that makes this honest

**The learning lives in the profile, not in the model.** No model is ever trained or fine-tuned on
anyone's data (PRD 9.5). That is what makes "How Ally sees you" truthful: every inference is a row the
person can read, correct or delete, and deleting it actually changes the next suggestion.

A learned line the person removes sets `removed_by_user = true` and is **never read again**. It is not
deleted, so the same inference is not re-derived from the same evidence next week.

---

## 6. Profile slices

A call gets only what it needs (PRD 12.7). The slices are explicit so a call cannot quietly widen.

```ts
type ProfileSlice =
  // Answer writer, Picks writer
  | { budgetMinor: number | null; absoluteNos: string[]; personality: Personality;
      food: Food; learnings: string[]; languages: Language[] }
  // Settle-in planner
  | { fromAbroad: boolean; movedWith: string | null; stayLength: string | null;
      hasPlace: boolean; anchorAreaName: string | null }
  // Request router
  | { openToPeople: boolean; stayLength: string | null }
  // Weekly summary writer
  | { displayName: string }
  // Matching: not an AI call. Reads helper_settings and profile_embeddings only
  ;
```

**No slice contains gender, age, phone or email.** `private_attributes` is reachable only from the
matching service's women-only predicate, which returns a boolean rather than the value.

---

## 7. Tests

| Test | Asserts |
| --- | --- |
| `onboarding-order.spec.ts` | Essentials are asked first; the progress bar counts only applicable questions |
| `onboarding-skip.spec.ts` | Every question is skippable; a skip is distinguishable from an empty answer |
| `onboarding-resume.spec.ts` | Save-and-finish-later resumes at the same question |
| `onboarding-branch.spec.ts` | Each of the five branch conditions, including `stay_length: 'short'` suppressing the housing card |
| `voice-confirm.spec.ts` | A transcript is editable before it is sent and is not saved until confirmed |
| `profile-no-inference.spec.ts` | The Profile builder output schema has no field for health, religion, caste, gender or age |
| `public-summary.spec.ts` | `visible = true` without `agreed_at` is rejected by the database |
| `summary-fields.spec.ts` | The public summary response carries exactly the allowed field set |
| `learnings.spec.ts` | A removed learning is never read again and is not re-derived |
| `feedback-loop.spec.ts` | A `not_for_me` reason changes the next list **in the same request** |
| `helper-no-default.spec.ts` | "Any" stores null; null is not treated as zero anywhere |
| `persona-fixtures.spec.ts` | All eight personas produce the behaviour their row in HLD section 3 predicts |
