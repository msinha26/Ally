# Implementation specs

Derived from [`../engineering/hld/engineering-doc.md`](../engineering/hld/engineering-doc.md). Each file
here is self-contained: a developer can pick one up, read it alone, and build the thing it describes
without asking a question.

The HLD says *what* and *why*. These say *exactly what to write*.

## Read in this order

Dependency order, not importance order. Each of the first four is relied on by most of the rest.

| # | Spec | What it settles |
| --- | --- | --- |
| 1 | [`supabase-schema.sql`](supabase-schema.sql) | The whole database: 45 tables, 46 enums, constraints, indexes, triggers, 7 authorisation predicates, 68 RLS policies, storage buckets, grants |
| 2 | [`fixed-rules.md`](fixed-rules.md) | The ten rules PRD 8.5 calls "not AI", as pure function signatures with test vectors |
| 3 | [`grounding-and-confidence.md`](grounding-and-confidence.md) | How a fact earns the right to be shown, and how confidence is computed |
| 4 | [`ai-calls.md`](ai-calls.md) | All ten AI calls and the checker: input and output schemas, model config, prompt skeletons |
| 5 | [`auth-consent-and-authorization.md`](auth-consent-and-authorization.md) | Sign-in, the consent gate, sessions, the authorisation policy engine |
| 6 | [`onboarding-and-profile.md`](onboarding-and-profile.md) | The full question catalogue, profile synthesis, the public summary, learnings |
| 7 | [`id-verification.md`](id-verification.md) | The provider interface, the state machine, the 14-day lifecycle |
| 8 | [`matching-and-notifications.md`](matching-and-notifications.md) | Who gets notified, in what order, and the fan-out |
| 9 | [`chat-and-content-check.md`](chat-and-content-check.md) | The socket protocol, persist-before-deliver, the content check, strikes |
| 10 | [`moderation-and-safety.md`](moderation-and-safety.md) | Report, block, danger, the queue, the 6-hour SLA, the audit record |
| 11 | [`settle-in-plan-and-content.md`](settle-in-plan-and-content.md) | The content model, the ordering algorithm, staleness |
| 12 | [`checkins-scheduler-and-messaging.md`](checkins-scheduler-and-messaging.md) | The scheduler, channel fallback, WhatsApp templates, inbound webhooks |
| 13 | [`rhythm-and-calendar.md`](rhythm-and-calendar.md) | Slots, shared slots, the consent-gated calendar write |
| 14 | [`progress-metrics-and-surveys.md`](progress-metrics-and-surveys.md) | The survey instruments, the North Star, the funnel, helper impact |
| 15 | [`external-integrations.md`](external-integrations.md) | Every outside API: endpoints, parameters, quotas, caching, failure behaviour |
| 16 | [`frontend-implementation.md`](frontend-implementation.md) | Routes, the component contracts that enforce product rules, states |
| 17 | [`infrastructure-and-deployment.md`](infrastructure-and-deployment.md) | Region, services, the egress allowlist, retention jobs, CI gates |
| 18 | [`openapi.yaml`](openapi.yaml) | Machine-readable contract for the core endpoints |
| — | [`../../.env.example`](../../.env.example) | Every environment variable, grouped by service, with where to get it |

## Two things to know before you start

**The database is where several product rules actually live.** `picks` will not accept a row without a
distance and a reason. `profile_public_summaries` will not accept `visible = true` without a recorded
agreement. `plan_steps.content_item_id` is not nullable. These are not defensive extras, they are PRD
requirements expressed where they cannot be bypassed. If a constraint blocks you, the code is wrong, not
the constraint.

**Nothing here has been run.** The SQL was written without a Postgres instance available and checked
structurally only: balanced dollar-quoting, every referenced table and enum defined before use, a trigger
for every `updated_at` column, every table covered by a policy, and no policy reading the table it
protects. Run it once on a throwaway project before trusting it.

## What is deliberately not here

- **Prompt text.** [`ai-calls.md`](ai-calls.md) gives each prompt's structure, its shared guardrail and
  voice blocks, its input contract and its output schema. The wording is authored by the PM through meta
  prompting and versioned in Langfuse (PRD 12.2, 12.9), not frozen in this repository.
- **Seed data.** Cities, areas, checked content and the eight persona fixtures are a separate file.
- **The nine open items.** HLD section 15 lists them with owners. Where one of them touches a spec, the
  spec says so and says what happens meanwhile. No spec invents a number to fill a gap.

## On Supabase versus the HLD

The HLD chose Postgres in a single India region and left the operator open. The schema here is written for
the Supabase SQL Editor and runs there unmodified; three Supabase-specific pieces are guarded so it also
runs on self-managed Postgres 15 or later. Either way the region must be in India, which Supabase
supports as ap-south-1. See
[ADR-0002](../engineering/decisions/adr-0002-india-only-single-region.md).

If you go with Supabase, note what it does **not** replace: the NestJS app server still exists and still
holds every secret, because PRD 10.1 requires a single tier that talks to models and tools. Supabase is
the database, storage and auth provider, not the backend.
