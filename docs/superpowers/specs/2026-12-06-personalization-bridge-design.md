# Personalization: from a person's answers to the picks they see

**Status:** design, awaiting PM approval. No code written against it yet.
**Date:** 2026-12-06 (revised the same day — see §2)
**Scope:** AI calls 4 and 7 (`docs/specs/ai-calls.md`), the shared model
registry, `lib/taste.ts`, `lib/store.ts`, `supabase/schema.sql`.

---

## 1. The problem, measured

Ally asks 32 onboarding questions. **Nothing a person says changes what
they are shown.** Two independent holes cause it.

### 1.1 The signals are dead

`tasteSignals()` ([lib/taste.ts:57](../../../src/frontend/lib/taste.ts)) reads
exactly four inputs: `personality`, `interests`, `learnings`, `likedPlaces`.

- `personality` is a **hardcoded constant** — `{ initiative: "medium",
  socialEnergy: "ambivert", pace: "steady" }` at `lib/store.ts:244` and
  `lib/seed.ts:237`. Nothing ever writes it.
- `interests` is **never written anywhere** in the repository. Always `[]`.

Run against a fully onboarded person, every signal is dead:

```
prefersQuiet: false   prefersLively: false
prefersClose: false   prefersWellKnown: false
qualities: {}         categories: {}        because: []
defaultCategories: ["cafe","park","library","restaurant"]
```

All four preference flags are *structurally* unreachable: `prefersQuiet`
requires `socialEnergy === "introvert"`, a value nothing can set.

### 1.2 The Picks writer is a stub

AI call 7 is specified to rank the fetched candidates against the person.
What ships is [store.ts:458](../../../src/frontend/lib/store.ts):

```ts
function writeReason(place, wantsQuiet) {
  const picked = place.qualities.slice(0, 2);
  return picked.join(", ") || "close to you";
}
```

No model is called. It joins two pre-recorded qualities. Ranking is
`taste.fitFor`, driven by the dead signals above.

### 1.3 Consequence

Only the typed question, the budget and the location change a result. Two
people with opposite answers to all 32 questions get the same
cafe/park/library/restaurant list with zero `because` lines.

The same hole degrades people-matching: `helperScore`
([lib/store.ts:1440](../../../src/frontend/lib/store.ts)) computes
`shared = u.interests.filter(i => me.interests.includes(i)).length`, then
`taste = min(1, 0.4 + shared * 0.3)`. With `interests` always empty, `taste`
is frozen at `0.4` — **20% of the match score**.

The schema has the same hole: `profiles` has no `personality` and no
`interests` column.

### What this is not

Not a shortage of questions. The 32 are already rich enough. Nothing is lost
today either: every answer is preserved as raw text in `onboarding_answers`.
What is missing is the **bridge**.

---

## 2. Agreed understanding

PM decisions of 2026-12-06, recorded so the design can be checked against
them.

| Decision | Choice | Consequence accepted |
| --- | --- | --- |
| Which consumer first | **Places first, people after** | `fitFor` gains real signals; `helperScore`'s frozen `0.4` unfreezes once `interests` exist |
| Who reads free prose | **All by AI**, not a hybrid | Consistent with the no-deterministic-reading rule and the coming voice agent. Accepted cost: personalization depends on the model call succeeding |
| Shape of `interests` | **Free-form, matching becomes fuzzier** | Faithful to the person's words. Accepted cost: `helperScore`'s exact-match test is rewritten |
| **Revision:** who decides the final list | **An AI call sees the person AND the fetched results, and decides** | Verbatim: *"AI must be called to analyse 1) his personality / likes / dislikes and 2) results (places, events etc) returned from API for the selected area TO DECIDE ON THE PERSONALISED RECOMMENDATION"* |
| Writer / checker split | **Mistral writes, Claude checks** | Satisfies rule 2 and ADR-0003. Adds one Anthropic key |
| Model configuration | **Env-driven; no code change to swap a model** | Verbatim: *"keep it configurable enough so that models can be easily changed without requiring code change"* |

**Success criteria.** Two people who answer differently get visibly different
picks, each with a `because` line traceable to something they said; a person
who says they like biryani sees a biryani restaurant **when one is in the
fetched candidates for the selected area**; and two people sharing an
interest match higher than two who do not.

**Non-goal.** Changing the question set.

---

## 3. Constraints that are not choices

**`categories` must stay closed.** `GOOGLE_TYPE`
([places.ts:41](../../../src/frontend/lib/integrations/places.ts)) is a closed
13-key vocabulary — `cafe, coffee, restaurant, late night, bar, park, gym,
library, bookshop, grocery, pharmacy, salon, transport` — and
`toGoogleTypes` silently drops anything else (`?? []`). The AI must emit from
that list or the category never reaches a Places query.

**The Picks writer may only choose from what was fetched.** Rule 1: nothing is
stated without a fetched source. `placeRef` is copied from the payload;
`requireRealPlace` rejects anything else. The model cannot invent a
restaurant, and it cannot surface one that was never fetched.

**The model writes words, never numbers.** `rejectModelFacts` already throws
if a reason contains a digit. Every distance, travel time, price, rating and
opening hour is substituted by code from the payload.

**`interests` being open changes the matching code, not the rule.** Commit
`13bf0de` established that "lists the app depends on stay closed", pinned by
a test. Opening `interests` changes the dependency — exact intersection
becomes token overlap — rather than weakening the rule.

---

## 4. The two calls, and why both are needed

The biryani case needs both. Call 4 gets restaurants into the candidate pool;
call 7 finds the biryani one.

| | **Call 4 — Profile builder** | **Call 7 — Picks writer** |
| --- | --- | --- |
| Runs | once, at profile approval | per request, and on a For-you refresh |
| Decides | what to **fetch** | what to **show**, and why |
| Reads | the 32 answers | the profile, the fetched payloads, recent feedback |
| Emits | `personality`, `categories`, `interests` | a ranked list: `placeRef`, `reason`, `fitScore` |
| Model role | `writer` | `writer` |

If call 4 never puts `restaurant` in `categories`, no restaurant is fetched
for the area and call 7 has nothing to rank. If call 7 stays a stub, the
right candidates are fetched and then ordered by dead signals.

### 4.1 Call 4 output

| Field | Shape | Consumer |
| --- | --- | --- |
| `personality` | three closed enums — `initiative`, `socialEnergy`, `pace` | `defaultCategories`, and the four preference flags |
| `categories` | `Record<string, 0..1>`, keys restricted to the 13 `GOOGLE_TYPE` keys | which Places types are fetched |
| `interests` | `string[]`, free-form, capped and stripped | people matching, and call 7's input |

Extends the existing `/api/summarize` call to `profile-writer.v2.md` (v1 kept
unedited, PRD 12.8) rather than adding an eleventh AI call: it already
receives every answer and runs exactly once. The clarify prompt already
calls it "the onboarding-reading portion of the Profile builder call
(PRD 12.5)".

### 4.2 Call 7, as already specified

`docs/specs/ai-calls.md` §7 defines the input, output and eight code
post-processing steps. This design implements it rather than redefining it.
Five of the eight already exist in code: `stripAbsoluteNos`, `practicalFit`,
`rejectModelFacts`, `computeConfidence`, `safetyFlagFor`. **To build:**
`stripUncitedClaims`, `requireRealPlace`, `requireCompleteEvent`.

The model gets the profile's likes **and dislikes** — `absoluteNos` is a hard
filter applied in code afterwards, never a ranking penalty (R-13), so a
disliked place cannot survive a high `fitScore`.

If every pick is dropped, the request becomes `not_sure` with an offer to ask
locals. That path already exists.

---

## 5. The model registry

`docs/specs/ai-calls.md` §1 already specifies this and the code does not have
it. Today `MISTRAL_API_KEY` and `MISTRAL_MODEL` are read directly in three
places (`api/clarify`, `api/summarize`, `lib/replyAssess`), with no provider
abstraction and no family check.

**To build — `lib/ai/config.ts`:**

```ts
export const modelConfig = {
  writer:  { provider: env.AI_WRITER_PROVIDER,  model: env.AI_WRITER_MODEL },
  checker: { provider: env.AI_CHECKER_PROVIDER, model: env.AI_CHECKER_MODEL },
} as const;
```

Launch configuration, per the PM's choice:

```
AI_WRITER_PROVIDER=mistral     AI_WRITER_MODEL=mistral-small-2506
AI_CHECKER_PROVIDER=anthropic  AI_CHECKER_MODEL=claude-haiku-4-5
```

Swapping either is an env change. **Boot-time invariants, assertions that
throw rather than warn**, so — in the spec's own words — "a configuration
edit cannot break it":

1. `familyOf(checker) !== familyOf(writer)` (rule 2, ADR-0003)
2. every model id is pinned; a value ending in `latest` is rejected
3. no `temperature`, `top_p` or `top_k` is set anywhere

`lib/ai/providers/{mistral,anthropic}.ts` implement one interface. A shared
`runCall` wrapper holds retry, timeout, refusal handling and tracing once,
so a third provider is a new file and an env value — not a change to any
call site. The three existing Mistral call sites move onto the registry.

**`stop_reason: "refusal"` arrives with HTTP 200.** The wrapper checks it
before reading content; an unservable refusal takes the ordinary `not_sure`
path.

---

## 6. Failure behaviour

| Failure | Behaviour |
| --- | --- |
| Call 4 unavailable | `personality` neutral, `interests` `[]`, `categories` `{}`, `because` empty. Ally claims no personalization rather than inventing a reason |
| Call 7 unavailable | Fall back to the deterministic `fitFor` ranking and the existing `writeReason`. Degraded, not broken — and honest, because neither invents a fact |
| Checker unavailable | **Nothing is displayed.** Rule 2: the checker runs before anything reaches the screen. Two failures become "I'm not sure" plus an offer to ask locals |
| Checker fails a pick | That pick is dropped, not reworded. All dropped → `not_sure` |

This keeps rule 1 intact at every step: no signal, no claim.

---

## 7. Testing

| File | What it pins |
| --- | --- |
| `tests/unit/ai-config.test.ts` (new) | the family invariant **throws** when writer and checker share a family; a `latest` model id is rejected; no sampling parameter is ever set |
| `tests/unit/taste.test.ts` | the personality axes are now **reachable** — each flag true when its enum says so. These cases cannot exist today |
| `tests/unit/interests.test.ts` (new) | `sharedInterestCount`: "cricket"/"Cricket", "street food"/"Street Foods", no false match between "cooking" and "booking" |
| `tests/unit/picks-writer.test.ts` (new) | a model pick whose `placeRef` is not in the payload is rejected; a reason containing a digit is rejected; an `absoluteNos` hit is dropped even at `fitScore` 1.0; all dropped → `not_sure` |
| `tests/unit/prompts.test.ts` | the v2 contract; `v1` unedited |
| `tests/integration/behaviour.test.ts` | the biryani case end to end: a profile saying biryani plus a payload containing a biryani restaurant yields that restaurant with a reason naming it |

---

## 8. Files

```
src/frontend/lib/ai/config.ts                      (new; the registry)
src/frontend/lib/ai/runCall.ts                     (new; retry, refusal, tracing)
src/frontend/lib/ai/providers/mistral.ts           (new; from the 3 call sites)
src/frontend/lib/ai/providers/anthropic.ts         (new)
src/frontend/lib/prompts/profile-writer.v2.md      (new; v1 kept)
src/frontend/lib/prompts/picks-writer.v1.md        (new)
src/frontend/lib/prompts/answer-checker.v1.md      (new)
src/frontend/lib/prompts/compose.ts                (version pointers)
src/frontend/app/api/summarize/route.ts            (call 4 output)
src/frontend/lib/summarize.ts                      (sanitize the new fields)
src/frontend/lib/picks.ts                          (new; call 7 + the 3 missing steps)
src/frontend/lib/store.ts                          (use call 7; retire writeReason)
src/frontend/lib/taste.ts                          (consume emitted categories)
src/frontend/lib/interests.ts                      (new)
src/frontend/lib/types.ts                          (Profile.tasteCategories)
src/frontend/lib/persist.ts                        (mirror the three)
supabase/schema.sql                                (three columns)
tests/...                                          (per §7)
```

Schema:

```sql
alter table profiles
  add column if not exists personality jsonb,
  add column if not exists taste_categories jsonb not null default '{}'::jsonb;
alter table users
  add column if not exists interests jsonb not null default '[]'::jsonb;
```

---

## 9. Risks and open items

1. **Two model calls per request path, not one.** Call 7 plus the checker run
   on every places request. Latency and cost both roughly double versus the
   stub. `ai-calls.md` §15 holds the latency budget; this design should be
   measured against it before launch, not after.
2. **Personalization depends on one provider.** The PM accepted this. A
   Mistral outage degrades picks to the deterministic ranking.
3. **Nothing re-derives signals on a profile edit.** Call 4 runs at approval
   only; a later edit changes the answer but not the derived signals.
   Whether an edit re-runs it is open.
4. **"I moved for my spouse's job" has no `movedReason` code** and maps to
   `"other"`. Widening the union is a product decision, out of scope here.
5. **An Anthropic key is a new dependency and a new cost centre.** Checking
   is short and structured, so Haiku 4.5 at $1/$5 per MTok is cents per
   hundred requests — but it is not zero, and it is a second vendor in the
   request path.
6. **Rule 10, data residency.** Stored data stays in India (ADR-0002). The
   checker call sends a pick's reason and the payload facts to Anthropic.
   Whether that is "stored data" needs a decision before launch; `inference_geo`
   can pin where inference runs.

---

## 10. Review gate

Per the brainstorming workflow: this spec needs PM approval before an
implementation plan, and the plan before code. Nothing here is implemented.

Suggested build order, each independently shippable:

1. The model registry and `runCall`, with the three existing call sites moved
   onto it. No behaviour change; it is the floor everything else stands on.
2. Call 4's signals, plus the schema columns. Makes `categories` real, so the
   right candidates get fetched.
3. Call 7, plus the three missing post-processing steps.
4. The checker on Claude.
5. `interests` and the fuzzy people-matching.
