# ADR-0005 — The fixed rules live in code, and the schema backs them

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering, Product
- **Supersedes / superseded by:** —

## Context

**PRD 8.5** lists ten rules under the heading "Fixed rules (not AI)": the 20 km radius, same-city-always
for company, opt-in-only visibility for company, helper notification limits, chat-only contact with
numbers shared only by their owner, broker and business labels, Lanterns earned only on a yes and lost on
an upheld report, verification within 14 days, and a moderator decision within 6 hours. **PRD 5.4** adds
that several P0 features need no AI at all and use plain rules. **PRD 13.2** makes the same argument for
grounding: "These checks are plain code, not AI, so they can't be talked around."

The failure mode this guards against is specific and well documented. A rule written into a prompt is a
request, not a constraint. It degrades under a long context, it can be displaced by instructions hidden
in a fetched review or a chat message, and it cannot be unit tested. **PRD 8.3's** list of things Ally
never does "under any instruction" is precisely a list of things an attacker will try to instruct.

## Decision

**Every rule in PRD 8.5, and every grounding check in PRD 13.2, is implemented as code. The database
schema enforces the subset it can.**

Three layers, in order of strength:

**1. Database constraints, which the application cannot bypass.**

| Rule | Constraint |
| --- | --- |
| A public summary is never visible without agreement | `check (visible = false or agreed_at is not null)` on `profile_public_summaries` |
| A pick always has a distance and a reason | `check (distance_m is not null and reason <> '')` on `picks` |
| A plan step always has a checked-content source | `content_item_id` is `not null` on `plan_steps` |
| One thread awards at most one Lantern | partial unique index on `lantern_events (user_id, thread_id)` |
| A moderator cannot read an unshared thread | `check (thread_id is not null or conversation_shared = false)` on `reports` |
| Only places may widen beyond 20 km | `check (radius_km <= 20 or kind = 'places')` on `requests` |
| Each survey question is answered once per checkpoint | unique `(user_id, instrument, part, day_index)` |

**2. A `rules/` module of pure functions**, one file per rule, with no dependency on the AI module. The
dependency direction is the point: a fixed rule can never be influenced by a model's output. Coverage on
this module is **100% branch and build-blocking**, which is a stronger bar than anywhere else in the
codebase.

**3. The prompt guardrail block**, which is the weakest layer and is treated as such. It is byte-identical
across all ten prompts and it restates the rules, but nothing depends on it holding. It exists to make
the right behaviour likely, not to make the wrong behaviour impossible.

Confidence deserves a specific mention, because it looks like a model judgement and is not. **PRD 11.4**
says confidence "never comes from the model's own sense of how sure it is". It is computed by the
application from fit plus how much data backs the item. The model never emits a confidence value, and
`picks.confidence` is written by code.

## Consequences

**Good.** The rules survive prompt injection, long contexts, a model swap and a provider outage. Each one
is a test with a name, so "does Ally match people outside the city" has a verifiable answer rather than a
reassuring one. A reviewer can read `rules/` in a few minutes and know the safety envelope.

**Bad.** Changing a rule means a code change and, for the schema-backed ones, a migration. That is slower
than editing a prompt, and deliberately so. Some logic is expressed twice, in code and restated in the
guardrail block, so the two can drift; the mitigation is that only the code is authoritative and the
tests assert against the code.

**Accepted risk.** Database constraints make certain product changes into migrations. For rules this
central, that friction is a feature: a change to the 20 km rule or the consent gate should be visible in
a migration review, not slipped into a prompt edit.

## Enforcement

- `rules/` may not import from `ai/`. Lint rule, build-blocking.
- 100% branch coverage on `rules/`, `ai/verify/` and the confidence computation. A gap fails CI.
- One test per bullet in PRD 8.3's never-do list, named after the bullet it covers.
- The poisoned-corpus fixture, a review and a chat message that try to instruct the system, is part of
  the standard suite rather than a special exercise.
