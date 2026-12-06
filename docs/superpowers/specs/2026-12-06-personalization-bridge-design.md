# The personalization bridge: onboarding answers → recommendations

**Status:** design, awaiting PM approval. No code written against it yet.
**Date:** 2026-12-06
**Scope:** `R-13` curation, `US-xx` matching. Touches the Profile builder AI
call (PRD 12.5), `lib/taste.ts`, `lib/store.ts`, and `supabase/schema.sql`.

---

## 1. The problem, measured

Ally asks 32 onboarding questions. **None of the answers reach the
recommendation engine.**

`tasteSignals()` ([lib/taste.ts:57](../../../src/frontend/lib/taste.ts)) reads
exactly four inputs: `personality`, `interests`, `learnings`, `likedPlaces`.
Of those:

- `personality` is a **hardcoded constant** — `{ initiative: "medium",
  socialEnergy: "ambivert", pace: "steady" }` at `lib/store.ts:244` and
  `lib/seed.ts:237`. Nothing ever writes it. No answer, no AI call.
- `interests` is **never written anywhere** in the repository. Always `[]`.

Run against a fully onboarded person, every signal is therefore dead:

```
prefersQuiet: false   prefersLively: false
prefersClose: false   prefersWellKnown: false
qualities: {}         categories: {}        because: []
defaultCategories: ["cafe","park","library","restaurant"]
```

All four preference flags are *structurally* unreachable: `prefersQuiet`
requires `socialEnergy === "introvert"`, a value nothing can set.

**Consequence.** Nothing about who a person is changes their
recommendations. Only their typed question, their budget and their location
do. Two people with opposite answers to all 32 questions get the same
cafe/park/library/restaurant list, with zero `because` lines.

The same hole degrades people-matching. `helperScore`
([lib/store.ts:1440](../../../src/frontend/lib/store.ts)) computes
`shared = u.interests.filter(i => me.interests.includes(i)).length`, then
`taste = min(1, 0.4 + shared * 0.3)`. With `interests` always empty, `taste`
is frozen at `0.4` — and it is **20% of the match score**.

The schema has the same hole: `profiles` has no `personality` and no
`interests` column, so there is nowhere to persist them even if they existed.

### What this is not

It is not a shortage of questions. The 32 are already rich enough to build a
persona — arguably richer than needed. Nothing is lost today either: every
answer is preserved as raw text in `onboarding_answers`. What is missing is
the **bridge** from those answers to `TasteSignals`, and columns to hold it.

---

## 2. Agreed understanding

Decisions taken by the PM on 2026-12-06, recorded so the design can be
checked against them:

| Decision | Choice | Consequence accepted |
| --- | --- | --- |
| Which consumer first | **Places first, people after** | `fitFor` gains real signals; `helperScore`'s frozen `0.4` unfreezes as a side effect once `interests` exist |
| Who reads free prose | **All by AI** (not the hybrid) | Consistent with the no-deterministic-reading rule and with the coming voice agent. Accepted cost: personalization depends entirely on the model call succeeding |
| Shape of `interests` | **Free-form, and matching becomes fuzzier** | Faithful to the person's own words. Accepted cost: `helperScore`'s exact-match test must be rewritten |

**Success criteria.** Two people who answer the 32 questions differently get
visibly different picks, each with a `because` line traceable to something
they actually said; and two people who share an interest score higher as a
match than two who do not.

**Non-goal.** Changing the question set. That is a separate decision.

---

## 3. Two constraints that are not choices

**`categories` must stay closed.** `GOOGLE_TYPE` in
[lib/integrations/places.ts:41](../../../src/frontend/lib/integrations/places.ts)
is a closed 13-key vocabulary — `cafe, coffee, restaurant, late night, bar,
park, gym, library, bookshop, grocery, pharmacy, salon, transport` — and
`toGoogleTypes` silently drops anything else (`?? []`). A category key
outside that list cannot reach a Places query, so the AI must emit from the
list or the category lift never fires.

**`interests` being open changes the matching code, not the list.** Commit
`13bf0de` established the repo's principle that "lists the app depends on
stay closed", pinned by a test. Opening `interests` resolves that by changing
the dependency — exact intersection becomes token overlap — rather than by
weakening the rule.

---

## 4. Approach: extend the Profile builder, do not add a call

The profile-writer call already does most of this job: `POST /api/summarize`,
prompt `profile-writer.v1.md`, fired once from
[ReviewForm.tsx:40](../../../src/frontend/app/onboarding/review/ReviewForm.tsx),
already receives every answer, already returns strict JSON with a sanitize
layer and a deterministic fallback.

| Option | Verdict |
| --- | --- |
| **Extend `/api/summarize`** → `profile-writer.v2.md` | **Chosen.** One call, one pass over the answers, no new latency or cost, and the PRD's ten-call inventory is unchanged. The clarify prompt already calls this "the onboarding-reading portion of the Profile builder call (PRD 12.5)", so this is where it was always meant to live |
| A dedicated 11th AI call | Rejected: re-reads the same answers, costs a second call, needs a PRD amendment |
| Derive at read time inside `tasteSignals` | Rejected: a model call on every curation request |

Rule 9 (not multi-agent) holds either way — the app server starts the call at
a fixed step, and no call starts another.

---

## 5. Design

### 5.1 What v2 emits

Added to the existing `{summary_private, summary_public, distress}`:

| Field | Shape | Consumer |
| --- | --- | --- |
| `personality` | three closed enums — `initiative`, `socialEnergy`, `pace` (shape unchanged) | the four preference flags in `fitFor` |
| `categories` | `Record<string, 0..1>`, **keys restricted to the 13 `GOOGLE_TYPE` keys** | place search + category lift |
| `interests` | `string[]`, free-form, the person's own words, capped and stripped | people matching |

The split is deliberate: closed where the app has a hard contract with
Google, free-form where the PM chose faithfulness. `qualities` continues to
be derived inside `tasteSignals` as today — the AI does not emit it.

`v1` is kept unedited (PRD 12.8).

### 5.2 Storage

Existing homes are kept, so nothing moves:

- `p.personality` — already on `Profile`, stops being a constant
- `u.interests` — already on `User`, stops being always-empty
- `p.tasteCategories` — **new**

The hardcoded `{ initiative: "medium", socialEnergy: "ambivert", pace:
"steady" }` becomes the documented **neutral default**, not the only value.

Schema (`add column if not exists`, re-runnable against the provisioned
database):

```sql
alter table profiles
  add column if not exists personality jsonb,
  add column if not exists taste_categories jsonb not null default '{}'::jsonb;
alter table users
  add column if not exists interests jsonb not null default '[]'::jsonb;
```

### 5.3 Fuzzy interest matching

New module `lib/interests.ts`, one exported function:

```ts
export function sharedInterestCount(a: string[], b: string[]): number
```

Normalize (lowercase, strip punctuation, collapse whitespace, drop a trailing
`s`), then count token-set overlaps above a threshold. Pure, no I/O, 100%
branch-coverable.

`helperScore`'s `shared` calls it instead of `Array.includes`. The weight
(`0.4 + shared * 0.3`, capped at 1) is unchanged — only how `shared` is
counted changes.

### 5.4 Failure behaviour

No key, a timeout, a refusal or an off-spec reply leaves `personality` at the
neutral default, `interests` `[]`, `categories` `{}`, and `because` empty.
Ally then **claims no personalization** rather than inventing a `because`
line. This is the same discipline `lib/clarify.ts` already applies, and it
keeps rule 1 (nothing stated without a fetched source) intact.

`sanitizeSummaries` extends to enforce it independently of the prompt: any
`categories` key outside `GOOGLE_TYPE` is dropped, `personality` values
outside the three enums fall back to neutral, and `interests` are capped in
count and length and stripped of markup. The prompt is a request; the
sanitizer is the guarantee.

---

## 6. Testing

| File | What it pins |
| --- | --- |
| `tests/unit/taste.test.ts` | the personality axes are now **reachable** — each flag true when its enum says so. They are structurally dead today, so these cases cannot exist yet |
| `tests/unit/interests.test.ts` (new) | `sharedInterestCount`: "cricket"/"Cricket", "street food"/"Street Foods", no false match between "cooking" and "booking"; branch-complete |
| `tests/unit/prompts.test.ts` | the v2 output contract; `v1` unedited |
| `tests/unit/summarize.test.ts` | sanitize drops out-of-vocabulary category keys, clamps weights to 0..1, caps interests, falls back to neutral personality |
| `tests/integration/behaviour.test.ts` | two people with opposite answers get different picks, and each `because` line traces to a stated answer |

---

## 7. Files touched

```
src/frontend/lib/prompts/profile-writer.v2.md      (new; v1 kept)
src/frontend/lib/prompts/compose.ts                (version pointer)
src/frontend/app/api/summarize/route.ts            (schema + response)
src/frontend/lib/summarize.ts                      (sanitize the new fields)
src/frontend/lib/types.ts                          (Profile.tasteCategories)
src/frontend/lib/store.ts                          (write them; retire the constant)
src/frontend/lib/taste.ts                          (consume emitted categories)
src/frontend/lib/interests.ts                      (new; fuzzy overlap)
src/frontend/lib/persist.ts                        (mirror the three)
supabase/schema.sql                                (three columns)
tests/unit/{taste,interests,prompts,summarize}.test.ts
tests/integration/behaviour.test.ts
```

---

## 8. Risks and open items

1. **Personalization becomes dependent on one model call.** The PM accepted
   this. A Mistral outage degrades recommendations to neutral for everyone
   who onboards during it. Mitigation is honesty, not a fallback: Ally says
   nothing about taste it cannot source.
2. **"I moved for my spouse's job" has no `movedReason` code.** It currently
   maps to `"other"`, losing information. Widening the union is a product
   decision and is **not** in this spec.
3. **Nothing re-derives signals on a profile edit.** This spec writes them at
   onboarding confirm only. A later edit changes the answer but not the
   derived signals. Deciding whether an edit re-runs the call is open.
4. **`likedPlaces` and `learnings` are unaffected** and still accrue after
   onboarding, so a person's signals improve with use either way.

---

## 9. Review gate

Per the brainstorming workflow: this spec needs PM approval before an
implementation plan is written, and the plan needs approval before code.
Nothing here has been implemented.
