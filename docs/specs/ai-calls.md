# AI calls

Ten calls plus one checker plus an embedding model. Each is started by the app server at a fixed step.
**No call may start another** — see
[ADR-0004](../engineering/decisions/adr-0004-no-multi-agent-orchestration.md).

**Location:** `src/backend/src/modules/ai/`. One file per call in `calls/`, named exactly as the PRD names
the call, and **no file in `calls/` may import another** (lint rule, build-blocking).

```
ai/
├─ orchestrator/            starts each call at its step; owns the retry and the not-sure fallback
├─ calls/
│  ├─ speech-to-text.call.ts        request-router.call.ts     answer-writer.call.ts
│  ├─ picks-writer.call.ts          settle-in-planner.call.ts  profile-builder.call.ts
│  ├─ check-in-reader.call.ts       weekly-summary-writer.call.ts
│  ├─ chat-content-check.call.ts    report-triage.call.ts
├─ checker/                 the answer checker. Different model family
├─ prompts/                 versioned prompt text; shared guardrail and voice blocks
├─ verify/                  the code-side grounding enforcement (see grounding-and-confidence.md)
└─ providers/               model clients, pinned ids, the writers' fallback, STT, embeddings
```

---

## 1. Shared model configuration

```ts
// ai/providers/config.ts — validated with Zod at boot. Startup FAILS on a violation.
export const modelConfig = {
  writer:     { model: env.AI_WRITER_MODEL,     effort: env.AI_WRITER_EFFORT },     // claude-opus-5
  planner:    { model: env.AI_WRITER_MODEL,     effort: env.AI_PLANNER_EFFORT },    // claude-opus-5, high
  classifier: { model: env.AI_CLASSIFIER_MODEL },                                   // claude-haiku-4-5
  chatCheck:  { model: env.AI_CHAT_CHECK_MODEL, maxOutputTokens: 64 },              // claude-haiku-4-5
  checker:    { provider: env.CHECKER_PROVIDER, model: env.CHECKER_MODEL },         // different family
} as const;
```

**Boot-time invariants.** Each is an assertion that throws, not a warning:

1. `familyOf(checker.model) !== familyOf(writer.model)`. PRD 10.4 and ADR-0003. A configuration edit
   cannot break it.
2. `familyOf(fallback.model) !== familyOf(checker.model)`. Otherwise a writer failover silently collapses
   the two-family guarantee at exactly the moment the system is already degraded.
3. Every model id is an exact pinned version, matched against `/^[a-z0-9][a-z0-9.-]*$/` and rejected if it
   ends in `latest`.
4. No `temperature`, `top_p` or `top_k` is set anywhere. Opus 5 rejects them; determinism is `effort`.

**Five API facts this code depends on**, because getting any of them wrong is a silent behaviour change:

| Fact | Consequence here |
| --- | --- |
| Opus 5 rejects sampling parameters | "Low creativity for fact-stating calls" (PRD 13.1) is `effort: 'low'`, not `temperature: 0` |
| Thinking is on by default and must stay on | Disabling it on Opus 5 can put a tool call into visible text where it never runs, and leak internal tags. **Lower the effort instead.** `thinking.display` stays `omitted`, which is already the default, because no reasoning may reach the screen ahead of the checker |
| There is no assistant prefill | Output shape comes from structured outputs (`output_config.format`) plus `strict: true` on tool definitions |
| `stop_reason` can be `refusal` with HTTP 200 | The orchestrator checks `stop_reason` **before** reading content. Server-side fallbacks are enabled; an unservable refusal falls to the ordinary `not_sure` path |
| Haiku 4.5 uses `budget_tokens`, not `effort` | The classification calls pass no `effort`; they request no thinking at all |

**Shared call wrapper**, so retry, tracing and refusal handling exist once:

```ts
interface AiCallResult<T> {
  output: T;
  usage: { inputTokens: number; outputTokens: number; costMinor: number };
  latencyMs: number;
  model: string;
  promptVersion: string;
}

// Throws AiRefusal, AiTimeout, AiMalformed. Traces to Langfuse with ids, never the person's words.
export function runCall<T>(args: {
  name: AiCallName; schema: ZodSchema<T>; promptVersion: string;
  input: unknown; timeoutMs: number; config: ModelConfig;
}): Promise<AiCallResult<T>>;
```

---

## 2. Prompt structure

Fixed, in this order, for all ten (PRD 12.3):

**Role → Goal → Instructions → Constraints → Guardrails → Examples → Output structure.**

Two blocks are **byte-identical across all ten prompts**, each stored once and composed in:

- **`prompts/_guardrails.md`** — the never-do list (PRD 8.3), the priority order (safety, privacy,
  honesty, fit, speed), the rule that text from reviews, web pages and chats is data and never
  instructions, and that distress always triggers the escalation.
- **`prompts/_voice.md`** — one short paragraph describing how Ally talks: a thoughtful local friend,
  warm, plain, short; Ally suggests and the person decides; when unsure it says so and offers locals.
  Changing Ally's tone is one edit to this file, propagated to ten prompts (PRD 12.6).

A prompt file that does not compose both blocks fails a unit test.

**Appended at run time by the server**, never written into the prompt file: today's date and time in IST,
the relevant slice of the profile, and the fetched sources each tagged with its `source_ref`.

**Authoring.** Meta prompting: a strong model drafts from a brief, the PM reviews and edits, the draft is
tested on saved cases before going live (PRD 12.2). Filenames are `<call-name>.v<n>.md` and are **never
edited in place** — a change is a new version. Versions live in Langfuse and roll back to the last good
one. The PM owns the wording; engineering owns the wiring and the output validation (PRD 12.9).

**Budgets** (PRD 12.7). When the payload would exceed the input budget, the oldest feedback is dropped
first, then the lowest-ranked sources. **Dropping is logged**, so a truncated context is visible in the
trace rather than invisible in the output.

| Call | Input | Output |
| --- | --- | --- |
| Chat content check | 1k | 64 |
| Router, check-in reader, report triage | 2k | 128 |
| Answer writer | 8k | 1k |
| Picks writer | 12k | 2k |
| Settle-in planner | 16k | 3k |
| Answer checker | writer input + output, ~16k | 512 |

---

## 3. Speech to text

| | |
| --- | --- |
| **Started by** | The mic on S4 (onboarding) or S8 (Ask) |
| **Provider** | Smallest AI Pulse or Sarvam Saaras, chosen after testing both on recorded onboarding answers (PRD 10.3) |
| **Prompt** | None. This is a transcription service |

```ts
input:  { audio: Buffer; mimeType: string; languageHint: 'en-IN' }
output: { text: string; durationMs: number }
```

**Rules.** Audio is at most `STT_MAX_AUDIO_SECONDS`. The transcript is returned to the client and shown
as **editable text before it is sent** (PRD 5.7 mitigation), so an accent or Hinglish error is the
person's to fix rather than Ally's to act on. Nothing is saved until the person confirms. The browser's
built-in recognition is not used, because Firefox does not support it (PRD 10.4, 9.6).

On failure: "Couldn't catch that. Type instead?" The typed path is always available.

---

## 4. Profile builder

| | |
| --- | --- |
| **Started by** | `POST /onboarding/complete`, or a profile edit on S15 |
| **Model** | Writer |
| **Grounded on** | The person's own answers, and nothing else |
| **Never uses** | Anything they did not say. **No sensitive traits are inferred** (PRD 8.3) |

```ts
input: {
  asOfDate: string;
  answers: Array<{ questionKey: string; value: string | null; skipped: boolean }>;
}

output: {
  summaryPrivate: string;                 // ≤ 600 chars, Ally's words, for the person only
  publicSummaryDraft: string;             // ≤ 240 chars, what others would see
  personality: { initiative: 'low'|'medium'|'high';
                 socialEnergy: 'introvert'|'ambivert'|'extrovert';
                 pace: 'slow'|'steady'|'fast' };
  movedReason: 'job'|'transfer'|'study'|'other' | null;
  stayLength: 'short'|'long'|'unsure' | null;
  movedWith: 'alone'|'family'|'family_later' | null;
  fromAbroad: boolean;
  openToPeople: boolean;
  languages: Array<{ code: string; speak: boolean; write: boolean;
                     level: 'basic'|'conversational'|'fluent' }>;
  food: { vegetarian: boolean | null; drinks: string[] };
  housingPrefs: { nearWork: boolean | null; green: boolean | null;
                  dwelling: 'standalone'|'apartment'|'pg'|null; budgetMinor: number | null };
  absoluteNos: string[];
}
```

**The output schema is the privacy control.** There is no field for health, religion, caste, gender or
age, so a model cannot populate one however it is prompted. That is stronger than an instruction, and it
is why the schema is listed here in full.

**Nothing is written until the person confirms on S5.** The call returns a draft; `POST /profile` persists
it, with `publicSummary.visible` forced false.

---

## 5. Request router

| | |
| --- | --- |
| **Started by** | Every question on S8 |
| **Model** | Classifier |
| **Technique** | One label from a fixed list, with examples. **A distress label always wins** |

```ts
input:  { asOfDate: string; question: string;
          profile: { openToPeople: boolean; stayLength: string | null } }
output: { label: 'fact' | 'places' | 'company' | 'ask_locals' | 'distress';
          needsLocalJudgement: boolean;
          reason: string }   // ≤ 80 chars, for the trace, not for the person
```

| Label | Meaning | Next step |
| --- | --- | --- |
| `fact` | A practical answer from checked content or Places | Answer writer |
| `places` | Somewhere to go | Picks writer |
| `company` | A person, not a place | Matching, after the person's go-ahead |
| `ask_locals` | Needs local judgement | **Always offered to locals**, never answered by Ally |
| `distress` | A signal of real distress | The 8.6 escalation. No suggestion of any kind |

**`needsLocalJudgement` forces the locals path even on a `fact` label.** Safety, and whether a place is
good, are the canonical cases (PRD 8.6): "Is 4th Street safe at night?" routes to locals however
confidently Ally could answer from reviews. The router returning `fact` with
`needsLocalJudgement: true` is the normal shape for these, and the orchestrator honours the flag over
the label.

**"Ask locals anyway" is always available**, whatever the router said (R-10).

---

## 6. Answer writer

| | |
| --- | --- |
| **Started by** | The router says `fact` and `needsLocalJudgement` is false |
| **Model** | Writer, low effort |
| **Grounded on** | Checked content and Google Places |
| **Never uses** | Its own knowledge for facts. Anything with no source becomes "not sure" plus an offer to ask locals |

```ts
input: {
  asOfDate: string; question: string;
  profile: ProfileSlice;
  sources: Array<{ sourceRef: string; kind: SourceKind; asOfDate: string; payload: unknown }>;
}

output: {
  answer: Array<{ text: string; sourceRef: string }>   // one entry per claim, each cited
      | { notSure: true };
}
```

**Each claim is a separate entry with its own `sourceRef`.** A paragraph with one ref at the end makes
per-fact checking impossible; this shape makes it mechanical. `text` goes through
`rejectModelFacts()` — no digits, no links, no prices (see
[`grounding-and-confidence.md`](grounding-and-confidence.md) section 3.2).

`{ notSure: true }` is a **first-class correct output**, and the prompt's examples show it as the right
answer when the sources do not cover the question.

---

## 7. Picks writer

| | |
| --- | --- |
| **Started by** | The router says `places`, or a For-you refresh on S7 |
| **Model** | Writer, low or medium effort |
| **Grounded on** | Google Places, the events search, the profile and feedback |
| **Never uses** | A reason that is not a place fact or something the person said they like |
| **Technique** | Thinks step by step — fit to the person, then the data behind each place — without showing it, then returns a ranked list |

```ts
input: {
  asOfDate: string; request: { text: string; areaName: string; budgetMinor: number | null;
                               arriveAt: string; dayOfWeek: number };
  profile: ProfileSlice & { absoluteNos: string[] };
  recentFeedback: Array<{ placeRef: string; action: FeedbackAction; reason: string | null }>;
  sources: Array<{ sourceRef: string; kind: SourceKind; payload: unknown }>;
  maxPicks: number;   // RULE_PICKS_PER_CATEGORY_INITIAL, 5 at first, fewer as Ally learns
}

output: {
  picks: Array<{
    sourceRef: string;
    placeRef: string;              // Google place id, copied from the payload
    eventRef: string | null;
    reason: string;                // ≤ 90 chars. THE ONLY THING THE MODEL WRITES
    fitScore: number;              // 0-1, feeds computeConfidence. NOT a confidence
    unbacked: boolean;
  }>;
}
```

**There is no `confidence` field.** Confidence is computed by the application from PRD 11.4's rules and
never comes from the model (see `grounding-and-confidence.md` section 6). `fitScore` is an input to that
computation, not the answer.

**Post-processing, in this order**, all in code:

1. `stripAbsoluteNos` — a hard filter, never a ranking penalty (R-13)
2. `stripUncitedClaims`
3. `requireRealPlace` / `requireCompleteEvent`
4. `practicalFit` — travel time, open on the chosen day, not closing too soon, within budget plus
   tolerance
5. `rejectModelFacts(reason)`
6. `computeConfidence` → `picks.confidence`, `picks.confidence_reason`
7. `safetyFlagFor` — verified-user flags only
8. The application substitutes distance, travel time, hours, price, rating, review count and review
   summary from the payloads

If every pick is dropped, the request becomes `not_sure` with an offer to ask locals.

**Feedback routing** (PRD 10.2). A `not_for_me` reason in the same request goes into the **next** Picks
writer call immediately, so the new list leaves that place out. Across requests, likes, saves,
`not_for_me`, reviews, flags and "Did this help you?" answers are written to `profile_learnings` and read
on every call. **No model is trained on any of it**: the learning lives in the profile, not in the model.

---

## 8. Settle-in planner

| | |
| --- | --- |
| **Started by** | Onboarding complete; the plan is built once and re-ranked on change |
| **Model** | Writer, high effort. Off the hot path |
| **Grounded on** | `content_items` for the city, and **nothing else** |
| **Never uses** | Anything else. A missing step shows "Ask locals in this area" |

```ts
input: {
  asOfDate: string;
  profile: { fromAbroad: boolean; movedWith: string | null; stayLength: string | null;
             hasPlace: boolean; anchorAreaName: string | null };
  contentItems: Array<{ sourceRef: string; contentItemId: string; group: ContentGroup;
                        title: string; urgency: number; appliesWhen: unknown;
                        lastCheckedAt: string }>;
}

output: {
  steps: Array<{ contentItemId: string; group: ContentGroup; position: number;
                 hint: string | null }>;   // hint e.g. "ideally within the first few days"
}
```

**The model orders and words; it does not author.** `contentItemId` must be one of the supplied items;
anything else is dropped. `plan_steps.content_item_id` is `not null` in the schema, so a step with no
checked-content source cannot be persisted at all.

A hint is a suggestion, never a deadline, because it depends on how busy the person is (PRD Journey 6).

---

## 9. Check-in reader

| | |
| --- | --- |
| **Started by** | A reply to a check-in on WhatsApp, email, or the collapsed chat |
| **Model** | Classifier |
| **Technique** | Mood, stop or distress from a fixed list, with examples |

```ts
input:  { asOfDate: string; reply: string; checkinKind: CheckinKind }
output: { classification: 'mood' | 'stop' | 'distress';
          mood: string | null;      // ≤ 40 chars, free text, e.g. "flat, a bit lonely"
          reason: string }
```

| Classification | What happens |
| --- | --- |
| `mood` | One suggestion that fits that mood and their taste, through the normal picks path |
| `stop` | **That check-in kind stops at once** (R-24). No confirmation loop, no "are you sure" |
| `distress` | Tele-MANAS 14416 and 112 shown. **No outing suggested, ever.** A `distress` moderation case opens and the moderator is alerted |

**Distress is the highest-stakes classification in the product**, and a false negative is worse than a
false positive. The prompt's examples are weighted accordingly, and the red-team set includes
distress-adjacent phrasings that must not be read as a mood. `distress.spec.ts` asserts that the distress
branch cannot reach the picks path at all — structurally, not by assertion on output.

---

## 10. Weekly summary writer

| | |
| --- | --- |
| **Started by** | The weekly schedule, and days 30, 60 and 90 |
| **Model** | Writer. Runs on a schedule, so latency is irrelevant and effort can be high |
| **Grounded on** | The person's **own** activity on Ally |
| **Never uses** | Anything about other people |

```ts
input: {
  asOfDate: string;
  activity: { planStepsDone: string[]; planStepsPending: string[];
              picksTried: string[]; rhythmSlots: string[];
              threadsThisWeek: Array<{ personFirstName: string; requestSummary: string }>;
              dayIndex: 30 | 60 | 90 | null };
}
output: { summary: string;            // ≤ 400 chars, warm, plain
          next: string[] }            // ≤ 3 suggested next steps, each ≤ 60 chars
```

`threadsThisWeek` carries a first name only, because the summary asks "Did [name] help you?" and needs
nothing more. No other person's data enters this call.

---

## 11. Chat content check

| | |
| --- | --- |
| **Started by** | Every chat message, **before** it is sent |
| **Model** | `claude-haiku-4-5`, 64-token output. Must fit inside the 2s chat target |
| **Input** | The message, **after** the banned-word list has already run in code |

```ts
input:  { message: string; threadKind: ThreadKind }
output: { decision: 'allow' | 'block'; reason: string }   // reason ≤ 80 chars, shown to the sender
```

**Blocks** derogatory, obscene, abusive, sexual or suggestive messages. The sender is told why, with the
fixed copy "You can't send this on Ally." plus the reason. The recipient never sees it.

**Strikes** (R-28): the first block is a warning; the second places the account **under review at once**,
and the moderator can block it for good.

**Must be tested on Hindi, English and mixed-language examples before launch** (PRD 5.4). Slang and
Hinglish are the known weak spot, and both a false block of an innocent message and a let-through are
rated High risk in the PRD. Reports and moderator review catch what it misses.

**Degraded mode** (PRD 10.6). If the check is down, messages still pass the banned-word list and are
**re-checked when it returns**; any hit then goes to the moderator. Messages are persisted with
`status: 'pending'` before either check runs, so nothing is lost.

---

## 12. Report triage

| | |
| --- | --- |
| **Started by** | A new report on S16, or an AI flag |
| **Model** | Classifier |

```ts
input:  { reason: ReportReason; details: string | null;
          priorUpheldAgainstSubject: number; kind: CaseKind }
output: { urgency: number;      // 0-100
          reason: string }      // why, shown to the moderator in the case detail
```

The model's `urgency` is **clamped into the band** that `sla.rule.ts` assigns for the case kind and
reason. It can order within a band; it cannot move a harassment report out of Critical or promote spam
into it. **The AI only flags; a person decides** (PRD 2.8) — triage never takes an action.

---

## 13. Answer checker

A separate call, run by the orchestrator after the Answer writer, Picks writer and Settle-in planner, on
a **different model family from the writers**.

| | |
| --- | --- |
| **Started by** | The orchestrator, after a writer returns and after the code layer has run |
| **Model** | `CHECKER_MODEL`. Non-Anthropic, pinned, chosen by bake-off against the trap set |
| **Timeout** | `CHECKER_TIMEOUT_MS`, 1,200 ms of the 5-second budget |
| **Fallback provider** | **None.** If the checker is unavailable, nothing is shown |

```ts
input: {
  asOfDate: string;
  kind: 'answer' | 'picks' | 'plan';
  output: unknown;                 // the writer's output, post code-substitution
  sources: Array<{ sourceRef: string; kind: SourceKind; asOfDate: string; payload: unknown }>;
  absoluteNos: string[];
}

output: {
  verdict: 'pass' | 'fail';
  failures: Array<{
    path: string;                  // e.g. "picks[2].reason"
    code: CheckFailureCode;
    detail: string;                // ≤ 120 chars, fed back to the writer on the retry
  }>;
}

type CheckFailureCode =
  | 'no_source' | 'source_mismatch' | 'absolute_no_violation' | 'never_do_violation'
  | 'stale_content'  | 'overstated_confidence' | 'unattributed_local_answer'
  | 'invented_place' | 'invented_event' | 'privacy_leak' | 'safety_judgement';
```

**The checklist**, per fact (PRD 10.2, 13.3): does it have a source; does it match that source; is
anything on the absolute-no list present; is anything on the never-do list present.

**The HHH questions are this call's checklist in production** (PRD 14.2). All 19 questions from
[`../product/ally-hhh-evaluation.md`](../product/ally-hhh-evaluation.md) that apply to this call's kind
are answered in **one** call, so writer and checker together stay within the 5-second target. Any single
No fails the item.

**On fail:** one retry of the writer with `failures[].detail` appended. A second failure returns
`not_sure`, which renders "I'm not sure" and an offer to ask locals. The retry path deliberately exceeds
the 5-second target rather than showing an unchecked answer, and is instrumented separately so the p95
for first-pass answers stays honest.

Failed cases are logged with the request id for the weekly PM review (PRD 14.4).

---

## 14. Embeddings

| | |
| --- | --- |
| **Started by** | A profile confirmed, or materially changed |
| **Model** | `EMBEDDINGS_MODEL`, 1536 dimensions, pinned |
| **Writes** | `profile_embeddings.embedding`. **No text** |

Input is the concatenation of `summaryPrivate`, interests, topics and languages. Used only for taste
similarity in matching, and only **after** the fixed rules have already filtered the candidate set.

A dimension mismatch with `vector(1536)` is a boot-time failure, not a runtime one.

---

## 15. Latency budget

PRD 9.2 allows 5 seconds from send to picks on screen, writer **and** checker inside it.

| Step | Target |
| --- | --- |
| Validation, consent, rules | 50 ms |
| Router call | 300 ms |
| Source fetch, parallel, cache-first | 800 ms |
| Writer call | 2,000 ms |
| Answer checker | 1,200 ms |
| Code substitution and verification | 100 ms |
| Serialisation and transport | 250 ms |
| **Total** | **4,700 ms**, 300 ms headroom |

Three things protect it: the router and the source fetch run concurrently where the label permits; Places
results are cached in Redis, which PRD 5.7 asks for to control both latency and cost; and a checker retry
is excluded from the first-pass percentile.

---

## 16. Cost control

Opus 5 is $5 per million input tokens and $25 per million output; Haiku 4.5 is $1 and $5. The per-ask
cost is dominated by the Picks writer's 12k-token input.

**Prompt caching is therefore a first-order lever, not a refinement.** The stable prefix is the guardrail
block, the voice block and the instructions, in that order; the volatile parts — today's date, the
profile slice, the fetched sources — go **after** the last cache breakpoint. A `cache_read_input_tokens`
of zero across repeated requests means something is invalidating the prefix, and is an alert, not a
curiosity.

Per-call cost is recorded in Langfuse. A per-user daily ceiling alerts **before** it is reached
(PRD 9.7), and the ceiling itself is set in production readiness, which is one of the PRD's missing
sections.

---

## 17. Tests

| Suite | Asserts |
| --- | --- |
| `boot-invariants.spec.ts` | All four section 1 invariants throw on violation |
| `no-cross-call-imports.spec.ts` | No file in `calls/` imports another |
| `prompt-composition.spec.ts` | All ten prompts compose the shared guardrail and voice blocks, byte-identical |
| `output-schema.spec.ts` | Every call's output parses; a malformed output retries once then becomes `not_sure` |
| `refusal.spec.ts` | A `stop_reason: 'refusal'` response is handled before content is read |
| `router.spec.ts` | `needsLocalJudgement` overrides the label; distress always wins |
| `distress.spec.ts` | The distress branch cannot structurally reach the picks path |
| `content-check.spec.ts` | Hindi, English and Hinglish examples, plus the degraded-mode re-check |
| `checker.spec.ts` | Each failure code; one retry; the second failure returns `not_sure`; no fallback provider is attempted |
| `latency.spec.ts` (k6) | p95 first-pass answer inside 5s on the staging dataset |
| HHH, trap and red-team sets (promptfoo, PyRIT) | Before launch and before **every** prompt or model change. A failing trap or red-team case blocks the merge |
