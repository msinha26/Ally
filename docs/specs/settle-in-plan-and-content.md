# Settle-in plan and checked content

The step-by-step guide through the first month, and the content model behind it.

**The constraint that defines this module:** the Settle-in planner is grounded on **checked content
only** (PRD 11.2). It may not use Google Places, web search, or the model's own knowledge. A missing step
shows "Ask locals in this area" rather than being invented.

**Location:** `src/backend/src/modules/plan/`, `src/frontend/app/(app)/plan/`.

---

## 1. The content model

`content_items` is Ally's own per-city content, and the only source a plan step may have.

```sql
content_item_id  not null  references content_items (id)   -- on plan_steps
```

**That column is not nullable**, so a plan step with no checked-content source cannot be persisted. The
database refuses it, not just the service.

### 1.1 Every item has an owner and a review date

R-20: "each content item has an owner and a review date." `owner_user_id` is `not null` with
`on delete restrict`, so an owner cannot be deleted out from under their content.

| Field | Purpose |
| --- | --- |
| `owner_user_id` | A named person, not a team. Flagged when the item goes stale |
| `last_checked_at` | Shown to the person as "last checked" |
| `review_due_at` | Past this, the item renders "may be out of date" |
| `urgency` | 0–100, the input to ordering |
| `applies_when` | JSONB predicate, e.g. `{"from_abroad": true}` |

### 1.2 The five groups

PRD Journey 6, in the order they usually matter:

| Group | Contains |
| --- | --- |
| `area` | Choosing where to live. Links to find-a-place through locals |
| `home` | Wi-Fi, electricity, gas, furniture, kitchen basics |
| `essentials` | SIM, groceries, pharmacy, a doctor, clinics and hospitals |
| `transport` | Metro card, transport apps, usual auto fares |
| `formalities` | Registrations, for example for someone from abroad |

### 1.3 What a step carries

Each step shows, per R-20: how to do it, **who to call with phone numbers** (tap to call), official
links, where the information comes from, related picks, and **"Ask locals in this area"**.

Tap-to-call numbers are the one place Ally renders a phone number, and they are **institutional** numbers
from checked content — an electricity provider, a gas agency, a hospital. Never a person's. That
distinction is why `content_items.phone_numbers` exists and no user table has an equivalent.

---

## 2. Generating a plan

`POST`-free: the plan is built once when onboarding completes, read by `GET /plan`, and re-ranked on
change.

### 2.1 Candidate selection

```sql
select * from content_items
where city_id = :city_id
  and applies_when <@ :profile_predicate   -- jsonb containment
order by urgency desc;
```

`applies_when` is evaluated **in code** against the profile, because containment alone cannot express
"only if they have not found a place". The predicate inputs are exactly: `from_abroad`, `moved_with`,
`stay_length`, `has_place`, `member_kind`.

### 2.2 The planner call

See [`ai-calls.md`](ai-calls.md) section 8. The model receives the candidate items and returns an
**ordering** plus an optional hint per step.

**The model orders and words; it does not author.** A returned `contentItemId` that was not supplied is
dropped. The step's title, body, phone numbers and links come from the row, never from the model.

### 2.3 Ordering rules

| Rule | Detail |
| --- | --- |
| Most urgent first | `urgency` is the base signal |
| `from_abroad = true` | **Formalities first.** Lukas's plan opens with registration, not with a gym (PRD 6.1 persona table) |
| `has_place = false` | The `area` group leads |
| `has_place = true` | The `area` group is omitted; `home` leads |
| `stay_length = 'short'` | **The `area` group is omitted entirely.** Tara's company arranged her stay; a housing plan would be noise |
| `moved_with = 'family'` | Family items in `essentials` rank up: a paediatrician, schools |

### 2.4 Hints are suggestions, never deadlines

A step may carry "ideally within the first few days". PRD Journey 6 is explicit that this "is a
suggestion, not a deadline, because it depends on how busy the person is."

So: no overdue state, no red, no count of missed steps, no nagging. A hint is text.

---

## 3. Progress and re-ranking

### 3.1 Status

`PATCH /plan/steps/:id` with `done`, `skipped` or `not_relevant`. Three, not two: skipping for now and
"not relevant to me" are different signals, and the second should never come back.

### 3.2 Re-ranking shows its reason

PRD 7.2 S13: "steps move when the situation changes, with a note ('Moved up because you found a place')."

```ts
interface ReorderResult {
  reordered: Array<{ stepId: string; from: number; to: number }>;
  note: string | null;   // user-visible, e.g. "Moved up because you found a place"
}
```

A silent reorder is a bug. If the plan changes under someone, they are told why, in one short line.

Triggers: `has_place` becomes true; a step is marked done and unblocks others; `arrived_on` passes a
threshold; a content item is updated.

### 3.3 After the basics

PRD Journey 6: "Once the basics are done, Ally shifts towards routine and company." When the `area`,
`home` and `essentials` groups are complete or skipped, the plan card on Home gives way to prompts
towards Rhythm (S14) and Find company (S10). The plan is not deleted, it recedes.

---

## 4. Staleness

### 4.1 What the person sees

An item past `review_due_at` renders **"may be out of date"** beside its last-checked date (PRD 11.5).
It is still shown: out-of-date guidance about a gas connection is more use than silence, as long as it is
labelled.

### 4.2 What the owner sees

A daily job selects items past review and notifies each named owner. The backlog is a tracked metric,
because stale content is the slow failure mode of this feature: nothing breaks, the advice just quietly
stops being true.

```sql
select owner_user_id, count(*) from content_items
where review_due_at < current_date group by 1;
```

### 4.3 Locals can flag a change

PRD 5.7's mitigation: "locals can flag changes." A flag on a plan step opens a content review task for
the owner. It does not edit the content, because a single local's report is not a verified fact.

---

## 5. Seeding a city

A city is not live until its content exists, which is why `cities.live` defaults to false.

**Minimum per city to go live**, derived from the five groups and the MEP's promise to cover the first
month:

| Group | Minimum items |
| --- | --- |
| `area` | One per launch neighbourhood: what the area is like, typical rents, how to get around |
| `home` | Electricity, water, gas, internet providers, waste collection |
| `essentials` | SIM providers, a hospital and a clinic, pharmacies, grocery options |
| `transport` | Metro or bus card, the usual auto and taxi fares, the apps people use |
| `formalities` | Resident registration for foreign nationals, address proof, police verification where it applies |

Each needs a named owner and a review date before the city flips to `live`. The seed file is separate and
is not part of the schema.

---

## 6. S13 states

| State | Shows |
| --- | --- |
| Loading | The groups with skeleton rows |
| Normal | Groups, each step with its status and any hint, and overall progress |
| Step detail | How to do it, tap-to-call numbers, official links, **where the information comes from**, related picks, Ask locals in this area |
| Stale step | "may be out of date", with the last-checked date |
| Reordered | The note, shown once |
| Complete | The basics done; prompts towards Rhythm and Find company |
| No content for this city | The city should not be live. If it happens, say so plainly and offer Ask locals |

---

## 7. Tests

| Test | Asserts |
| --- | --- |
| `plan-source.spec.ts` | Every step has a `content_item_id`; the database rejects one without |
| `planner-no-authoring.spec.ts` | A returned id that was not supplied is dropped; title, body, numbers and links come from the row |
| `plan-order.spec.ts` | Each row of the ordering table, including formalities-first for `from_abroad` |
| `plan-short-stay.spec.ts` | `stay_length: 'short'` omits the `area` group entirely |
| `plan-has-place.spec.ts` | `has_place: true` omits `area` and leads with `home` |
| `reorder-note.spec.ts` | Every reorder carries a user-visible reason; a silent reorder fails the test |
| `hints-not-deadlines.spec.ts` | No overdue state, no red, no missed-step count |
| `staleness.spec.ts` | Past `review_due_at` renders the label and is still shown; the owner is notified |
| `owner-required.spec.ts` | A content item cannot be created without an owner, and an owner cannot be deleted while owning items |
| `tap-to-call.spec.ts` | Only institutional numbers from content items are ever rendered as `tel:` links |
