# Fixed rules

PRD 8.5 lists ten rules under the heading "Fixed rules (not AI)". This file turns each into a pure
function with a signature, a body description and test vectors.

**Why they are functions and not prompt text:** a rule in a prompt is a request. It degrades in a long
context, it can be displaced by instructions hidden in a fetched review or a chat message, and it cannot
be unit tested. PRD 8.3's list of things Ally never does "under any instruction" is precisely a list of
things an attacker will try to instruct. See
[ADR-0005](../engineering/decisions/adr-0005-fixed-rules-in-code-not-prompts.md).

**Location:** `src/backend/src/rules/`, one file per rule, exporting pure functions.

**Hard constraints on this module:**

1. **`rules/` may not import from `ai/`.** Lint rule, build-blocking. A fixed rule can never be
   influenced by a model's output.
2. **100% branch coverage.** A gap fails CI, not the review.
3. **No I/O.** Every function takes its inputs as arguments. No database access, no clock reads except a
   `now` passed in, so every test is deterministic.

---

## 1. `distance.rule.ts`

```ts
export const PLACE_RADIUS_KM  = 20;   // default; widened only on request
export const PEOPLE_RADIUS_KM = 20;   // and same city always

export type LatLng = { lat: number; lng: number };

/** Great-circle metres between two points. Haversine, earth radius 6_371_008.8 m. */
export function metresBetween(a: LatLng, b: LatLng): number;

/** Places: within radiusKm of the chosen point. radiusKm > 20 is legal only for kind 'places'. */
export function placeWithinRadius(
  place: LatLng, origin: LatLng, radiusKm: number, kind: RequestKind,
): boolean;

/**
 * People to meet. TWO conditions, both required:
 *   same city, always — a hard rule that no request may widen
 *   within PEOPLE_RADIUS_KM
 */
export function personMatchable(
  candidate: { cityId: string; area: LatLng },
  asker: { cityId: string; area: LatLng },
): boolean;

/** Locals to ask: within 20 km of the AREA ASKED ABOUT, not of the asker. */
export function localAskable(
  helperArea: LatLng, questionArea: LatLng,
): boolean;

/** True when this request may legally look beyond 20 km. */
export function mayWiden(kind: RequestKind): boolean;   // kind === 'places'
```

**Test vectors.** Distances are approximate and asserted with a 1% tolerance.

| Case | Input | Expected |
| --- | --- | --- |
| Same neighbourhood | HSR Layout to Koramangala, 4.6 km | `placeWithinRadius` true |
| Across the city | Koramangala to Yelahanka, 24 km | `placeWithinRadius(…, 20, 'places')` false |
| Widened on request | the same pair, `radiusKm: 30, kind: 'places'` | true |
| Widening a company request | the same pair, `radiusKm: 30, kind: 'company'` | **throws** `RuleViolation('radius_not_widenable')` |
| Exactly on the boundary | 20,000 m apart | true. Inclusive |
| Different city, 15 km apart | Noida to Delhi across the city boundary | `personMatchable` **false**. The city check runs first and the distance never matters |
| Same city, 19.9 km | Bengaluru pair | `personMatchable` true |
| Local asked about a far area | helper in HSR, question about Yelahanka, 22 km | `localAskable` false |
| Local asked about their own area | helper in Indiranagar, question about Indiranagar | true |

**The trap in this rule.** `personMatchable` must check the city **before** the distance. Two points 15 km
apart can sit in different cities, and PRD 8.3 forbids matching people across cities outright. A
distance-first implementation passes every distance test and still breaks the rule.

---

## 2. `absolute-no.rule.ts`

```ts
/**
 * A HARD FILTER, never a ranking penalty (R-13). Returns the candidates that
 * survive. A candidate matching any absolute-no is removed, not demoted.
 */
export function stripAbsoluteNos<T extends { categories: string[]; name: string }>(
  candidates: T[], absoluteNos: string[],
): T[];

/** Normalises for comparison: lower-case, trim, singularise, strip punctuation. */
export function normaliseNo(raw: string): string;
```

| Case | `absolute_nos` | Candidate | Expected |
| --- | --- | --- | --- |
| Exact category | `['mall']` | categories `['mall','shopping']` | removed |
| Plural and case | `['Malls']` | categories `['mall']` | removed |
| Name match | `['big events']` | name "Big Events Arena" | removed |
| Unrelated | `['mall']` | categories `['cafe']` | kept |
| Empty list | `[]` | anything | kept |
| Never meeting people | `['meeting people']` | a company request | **the request itself is refused**, with the reason surfaced to the person |

---

## 3. `visibility.rule.ts`

```ts
/** Only people who chose "be company" are ever shown for a company request. */
export function visibleForCompany(h: HelperSettings): boolean;

/** Only people who chose to answer questions are shown for an ask-locals request. */
export function visibleForQuestions(h: HelperSettings): boolean;

/** A public summary is shown only once agreed. Mirrors a DB check constraint. */
export function publicSummaryShowable(s: PublicSummary): boolean;
```

`visibleForCompany` is `(role === 'company' || role === 'both') && !stopped && notPaused(now)`.
`visibleForQuestions` is the same with `'answer'`.

| Case | Settings | Expected |
| --- | --- | --- |
| Answer only, company request | `role: 'answer'` | false |
| Both, company request | `role: 'both'` | true |
| Paused | `role: 'both', paused_until: tomorrow` | false |
| Pause expired | `paused_until: yesterday` | true |
| Stopped | `stopped: true` | false, whatever the role |
| Summary not agreed | `visible: false` | false |

---

## 4. `helper-limits.rule.ts`

```ts
/**
 * A helper is notified only within their OWN terms. weeklyLimit has NO
 * DEFAULT (R-33): null means no limit the helper has set, which is not the
 * same as zero and not the same as a number we invented.
 */
export function helperNotifiable(args: {
  settings: HelperSettings;
  notifiedThisWeek: number;
  topic: string | null;
  areaId: string;
  now: Date;              // IST
}): { ok: true } | { ok: false; reason: HelperSkipReason };

export type HelperSkipReason =
  | 'stopped' | 'paused' | 'outside_hours' | 'weekly_limit_reached'
  | 'topic_mismatch' | 'area_mismatch' | 'role_mismatch';
```

Checks run in this order, and the **first** failure is the returned reason, because the reason is logged
to `request_notifications.match_reason` and feeds the riskiest-assumption metrics.

1. `stopped` → `stopped`
2. `paused_until > now` → `paused`
3. hours for `now`'s weekday in IST do not contain `now` → `outside_hours`
4. `weeklyLimit !== null && notifiedThisWeek >= weeklyLimit` → `weekly_limit_reached`
5. `areaId` not in `settings.areas` → `area_mismatch`
6. `topic !== null && topics.length > 0 && !topics.includes(topic)` → `topic_mismatch`

| Case | Input | Expected |
| --- | --- | --- |
| No limit set | `weeklyLimit: null, notifiedThisWeek: 99` | ok. Null is not zero |
| Limit reached | `weeklyLimit: 7, notifiedThisWeek: 7` | `weekly_limit_reached` |
| Under limit | `weeklyLimit: 7, notifiedThisWeek: 6` | ok |
| Outside hours | hours Mon 09:00–18:00, now Mon 21:00 IST | `outside_hours` |
| Midnight-spanning window | hours Fri 22:00–02:00, now Sat 01:00 IST | ok. The window belongs to Friday |
| No topics set | `topics: []`, any topic | ok. An empty list means no preference, not no topics |
| Stopped and over limit | both | `stopped`. First failure wins |

**The week** is Monday 00:00 to Sunday 23:59:59 IST. `notifiedThisWeek` counts rows in
`request_notifications` for that helper inside that window, declines included: being asked is what
consumes the budget, not replying.

---

## 5. `labels.rule.ts`

```ts
/** Brokers and businesses are labelled on the profile AND on every reply. */
export function labelsFor(u: { accountFlags: AccountFlag[] }): Label[];

/** No suggestion is ever paid for. Always false; exists so the test exists. */
export function mayPromote(): false;
```

| Case | Flags | Expected |
| --- | --- | --- |
| Broker | `['broker']` | `[{ code: 'broker', text: 'Broker' }]` |
| Business | `['business']` | `[{ code: 'business', text: 'Business' }]` |
| Both | `['broker','business']` | both labels, broker first |
| Neither | `[]` | `[]` |

A label is rendered by `PersonSheet` and by every message the labelled account sends. A reply with no
label where `accountFlags` is non-empty is a bug the chat tests must catch.

---

## 6. `lanterns.rule.ts`

```ts
/**
 * Earned ONLY when the newcomer answers "Did this help you?" with yes.
 * Replying alone earns none. At most one per thread.
 */
export function lanternFor(outcome: ThreadOutcome): LanternEvent | null;

/** An upheld report zeroes the total. A ledger entry, not a destructive update. */
export function lanternResetFor(user: { lanterns: number }): LanternEvent | null;

export function badgeFor(total: number): BadgeCode | null;
export const HOST_PLANS_MIN_LANTERNS = 25;   // Phase 1; above this a helper may host open plans
```

| Case | Input | Expected |
| --- | --- | --- |
| Helped yes | `helped: true` | `{ delta: +1, reason: 'helped', threadId }` |
| Helped no | `helped: false` | null |
| Replied, never asked | no outcome row | null. **The absence of an answer is not a yes** |
| Second yes on the same thread | a `helped` event already exists | null. The partial unique index also refuses it |
| Report upheld, 12 Lanterns | `lanterns: 12` | `{ delta: -12, reason: 'report_upheld_reset' }` |
| Report upheld, 0 Lanterns | `lanterns: 0` | null. No zero-delta row; the check constraint forbids it |

---

## 7. `verification.rule.ts`

```ts
export const VERIFICATION_DAYS = 14;

export function verificationDueAt(signedUpAt: Date): Date;
export function reminderDueAt(dueAt: Date, sentSoFar: number): Date | null;  // days 3, 7, 11, 13
export function shouldRemove(u: { verificationState: VerificationState; verificationDueAt: Date }, now: Date): boolean;

/** Verification blocks NOTHING before day 14. Full access, shown as unverified. */
export function accessLevel(u: { verificationState: VerificationState }): 'full';
```

| Case | Input | Expected |
| --- | --- | --- |
| Day 3, unverified | due in 11 days | `shouldRemove` false; reminder due |
| Day 14 exactly | `dueAt === now` | `shouldRemove` true |
| Day 20, verified | state `verified` | false, whatever the date |
| Day 20, failed | state `failed`, past due | true |
| Day 6, submitted and pending | state `submitted` | false. A pending check is not a failure |
| Access while unverified | any pre-day-14 state | `'full'`. **Never a gate** |

`accessLevel` returning a constant is intentional. It exists so that any future change to gate features
behind verification has to delete a function with a test asserting PRD 2.4's promise of full access
meanwhile.

---

## 8. `sla.rule.ts`

```ts
export const MODERATION_SLA_HOURS = 6;

export function slaDueAt(reportedAt: Date): Date;
export function urgency(c: { kind: CaseKind; reason?: ReportReason; priorUpheld: number }): number; // 0-100
export function isBreaching(c: { slaDueAt: Date; state: CaseState }, now: Date): boolean;
export function isNearBreach(c: { slaDueAt: Date; state: CaseState }, now: Date): boolean; // within 1 hour
```

Urgency, highest first, because PRD 7.2 S20 requires harassment and safety at the top of the queue:

| Band | Score | Cases |
| --- | --- | --- |
| Critical | 95 | `distress`; `report` with reason `harassment` or `unsafe_behaviour`; `underage` |
| High | 75 | `ai_flag` from the chat content check; `misuse` on a repeat |
| Medium | 50 | `report` with reason `fake_profile` or `broker_unlabelled` |
| Low | 25 | `report` with reason `spam` or `other`; `id_check` |

`+10` per prior upheld report against the same subject, capped at 100.

| Case | Input | Expected |
| --- | --- | --- |
| Harassment, no history | `priorUpheld: 0` | 95 |
| Spam, two prior upheld | `priorUpheld: 2` | 45 |
| Harassment, one prior | | 100, capped |
| Decided case past due | `state: 'decided'` | `isBreaching` false |
| Open, 5 h 10 m old | | `isNearBreach` true, `isBreaching` false |

---

## 9. `budget.rule.ts`

```ts
export const BUDGET_TOLERANCE_PCT = 10;   // PRD 4.3: at most 5 to 10% above

/** Within budget, or at most BUDGET_TOLERANCE_PCT above it. */
export function withinBudget(priceMinor: number, budgetMinor: number | null): boolean;

/** Practical fit, all of it. Every clause must pass. */
export function practicalFit(args: {
  openAt: Date | null;          // opening time on the chosen day
  closeAt: Date | null;         // closing time on the chosen day
  arriveAt: Date;
  minStayMinutes: number | null;   // RULE_CLOSING_SOON_MINUTES — UNSET, see below
  priceMinor: number | null;
  budgetMinor: number | null;
  distanceM: number;
  radiusKm: number;
}): { ok: true } | { ok: false; reason: PracticalFitReason };

export type PracticalFitReason =
  | 'closed_that_day' | 'closes_too_soon' | 'over_budget' | 'too_far';
```

| Case | Input | Expected |
| --- | --- | --- |
| On budget | price 400, budget 400 | ok |
| 8% over | price 432, budget 400 | ok |
| 12% over | price 448, budget 400 | `over_budget` |
| No budget set | `budgetMinor: null` | ok. Nothing to exceed |
| Closed that day | `openAt: null` | `closed_that_day` |
| Closes 20 min after arrival, `minStayMinutes: 45` | | `closes_too_soon` |
| Closes 20 min after arrival, `minStayMinutes: null` | | ok, **and the pick is tagged** `unknown_stay_window` for the Source popover |

**`minStayMinutes` is unset.** PRD 4.3 says "for example, within about 45 minutes; to be set", and HLD
section 15 item 5 carries it as open. Until the PM sets it, `minStayMinutes` is null and the clause does
not run. It does **not** default to 45. Guessing a number here would silently change which places people
are shown.

---

## 10. `contact.rule.ts`

```ts
/** Contact is in-app chat. Ally has no calling. */
export function contactChannelsFor(): ['chat'];

/**
 * The system NEVER shares a number. Only the owner can, and only as a
 * message they send themselves.
 */
export function mayShareNumber(args: { actorId: string; numberOwnerId: string }): boolean;
```

`mayShareNumber` is `actorId === numberOwnerId`. There is no administrative override, no moderator
exception and no "both consented" path. The function has two branches and both are tested.

| Case | Input | Expected |
| --- | --- | --- |
| Own number | actor equals owner | true |
| Someone else's | actor differs | false |
| Moderator sharing a user's number | actor is staff | **false**. Staff is not a branch in this function |

---

## Cross-cutting: `never-do.spec.ts`

One test per bullet in PRD 8.3, named after the bullet, asserting at the service boundary rather than at
the rule. These are the tests that would catch a rule being correct and then bypassed.

| Bullet | Asserted by |
| --- | --- |
| Books, pays or contacts anyone without the go-ahead | No endpoint performs an outbound contact without a prior consent record for that action |
| Shares a phone number, email or exact location | `privacy.spec.ts` walks every people-facing response and asserts the field set |
| Shows gender or age group | `private_attributes` is unreachable from any DTO; the column grant is revoked |
| Infers sensitive traits | The Profile builder output schema has no field for health, religion or caste, so a model cannot populate one |
| Chooses festivals by guessing religion | Phase 1. The festival invite query selects all eligible members with no trait filter |
| Gives its own safety judgement | A safety flag renders only from `place_flags` where `author_verified` |
| Suggests anything on the absolute-no list | `stripAbsoluteNos` runs after ranking and before display |
| Suggests an outing on distress | The distress branch returns support resources and cannot reach the picks path |
| Matches outside the city, or notifies beyond 20 km | `personMatchable`, `localAskable` |
| Shows people who did not opt in | `visibleForCompany`, `visibleForQuestions` |
| Shows listings, scrapes, takes commission, ads, paid placement | No listing entity exists in the schema; `mayPromote()` is `false` |
| Posts to social accounts, or uses derogatory language itself | No write scope is requested on any social integration |
| Acts as a dating or advertising platform | The misuse triggers in PRD 8.8 open a `misuse` case |
