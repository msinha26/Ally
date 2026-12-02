# Infrastructure and deployment

Region, services, the egress allowlist, the scheduled jobs that enforce retention, and the CI gates.

**The constraint everything else bends around:** PRD 9.1 states that all personal data, IDs and chats are
stored on servers in India. See
[ADR-0002](../engineering/decisions/adr-0002-india-only-single-region.md).

---

## 1. Topology

Single region, **AWS ap-south-1 (Mumbai)**, at least two availability zones.

| Component | Service | Notes |
| --- | --- | --- |
| Web app | Next.js container on ECS Fargate | **Not a global edge platform.** See section 1.1 |
| App server | NestJS container on ECS Fargate | The only tier holding secrets |
| Database | RDS PostgreSQL 16, multi-AZ, with pgvector and PostGIS | Or a Supabase project in ap-south-1 |
| Cache and queues | ElastiCache Redis 7, multi-AZ | Places cache, BullMQ, rate limits |
| Object storage | S3, private, SSE-KMS | ID images, onboarding audio |
| AI observability | Langfuse, self-hosted container | Traces stay on Ally's own servers |
| Secrets | AWS Secrets Manager, KMS-encrypted | Rotated; never in an image or an env file in the repo |
| Egress | NAT gateway with a hostname allowlist | Section 3 |

### 1.1 Why the web tier is not on the edge

The convenient default for Next.js is a global edge platform. It puts session data, and therefore
personal data, on servers outside India, and it makes the location of any incidental cache a vendor
implementation detail rather than something the team controls. Both are disqualifying under PRD 9.1.

The cost is real and accepted: no edge acceleration, so first-byte latency outside India is worse. Ally's
users are, by definition, living in the city they are settling into.

### 1.2 Uptime

PRD 9.3 sets 99.5%. Single-region means a region-level failure is an outage; the mitigation is
**multi-AZ, not multi-region**, because a second region outside India is not available to this product.
Multi-AZ RDS and at least two AZs for the containers are therefore not optional.

---

## 2. Environments

| Environment | Region | Data |
| --- | --- | --- |
| `local` | developer machine | Docker Postgres and Redis, seeded fixtures. **Never production data** |
| `staging` | ap-south-1 | Synthetic data only. Model calls to real providers, with a spend cap |
| `production` | ap-south-1 | Real data |

**No production data in any lower environment, ever.** Not an anonymised copy, not a subset. The eight
persona fixtures plus the frozen source corpus are what staging and local run on, which is also what
makes tests deterministic.

---

## 3. The egress allowlist

Infrastructure-as-code pins the region; a resource declared elsewhere fails the plan. Outbound hostnames
are allowlisted at the network layer, so an unlisted host is a **deploy-time failure**, not a runtime
surprise.

The permitted hosts are listed in
[`external-integrations.md`](external-integrations.md) section 1. Two categories of egress are permitted
because the PRD contemplates them: model and speech-to-text calls carrying only the text or audio for one
request, and tool calls carrying the minimum each needs.

**Explicitly not permitted:** any third-party browser analytics SDK, any error-tracking service that
would receive request bodies, and any CDN caching of authenticated responses. Analytics is server-side.

The link-preview fetcher is the one path that reaches arbitrary hosts. It runs through a separate egress
route with its own limits and its own SSRF guard.

---

## 4. Scheduled jobs

BullMQ repeatable jobs on Redis. The ones that enforce a PRD requirement rather than a convenience are
marked.

| Job | Cadence | Enforces |
| --- | --- | --- |
| `verification.sweep-day-14` | hourly | **R-06, PRD 8.5.** Removes accounts unverified past 14 days. Hourly so nobody is removed hours off their deadline |
| `verification.remind` | daily | Days 3, 7, 11, 13 |
| `erasure.sweep` | daily | **PRD 9.5.** Erases data past `erase_after`, within 30 days of deletion |
| `reports.retention` | daily | **PRD 9.5.** Deletes reports and moderator decisions at one year |
| `checkins.sweep-daily` | 15 min | Daily mood check-ins |
| `checkins.sweep-weekly` | 15 min | Weekly progress, with 30/60/90 appended when due |
| `checkins.pick-feedback` | one-shot, +48 h | The feedback prompt |
| `checkins.still-going` | monthly | Inside the weekly check-in |
| `rhythm.remind` | 15 min | Before each slot |
| `helper.impact-report` | weekly or monthly | Per the helper's choice |
| `content.staleness` | daily | **R-20.** Notifies each named owner of items past review |
| `messages.recheck` | 5 min | **PRD 10.6.** Re-checks messages sent while the content check was down |
| `places.cache-evict` | hourly | TTL eviction |
| `threads.no-reply-nudge` | 15 min | **Disabled** while `RULE_NO_REPLY_NUDGE_MINUTES` is unset |
| `sla.alarm` | 5 min | **PRD 8.5.** Alerts when the oldest open case passes 6 hours |
| `distress.ack-alarm` | 5 min | **PRD 10.6.** Pages the super admin on an unacknowledged alert |

### 4.1 Retention, precisely

| Data | Rule | Job |
| --- | --- | --- |
| Everything for a removed account | Erased within **30 days** | `erasure.sweep` |
| Reports and moderator decisions | Kept **1 year** for safety, then deleted | `reports.retention` |
| History shown to the person | Last **90 days** | A query filter, not a deletion |
| Saved picks | Until the person removes them | Exempt from the 90-day filter |
| General For-you lists | **1 to 2 days** | `requests` with no user action expire |
| ID images | While the account is active | Deleted on removal |
| Audit log | Retains the **action**, not the content, past erasure | — |
| `lantern_events` | Retained with the user id nulled | So another person's impact report stays arithmetically correct |

---

## 5. Observability

### 5.1 What is measured

Every PRD 9.2 and 9.3 target has a dashboard panel and an alert:

| Target | Alert when |
| --- | --- |
| Ask answer within 5 s | p95 breaches |
| Home and For-you within 2 s | p95 breaches |
| Locals notified within 1 minute | p95 breaches |
| Chat delivered within 2 s | p95 breaches |
| Content check before send, no noticeable delay | p95 of the check breaches 500 ms |
| Moderator decision within 6 hours | The oldest open case passes the window |
| Uptime 99.5% | Rolling 30-day budget consumed |

Plus, from PRD 10.5: the **checker fail rate**, the **"not sure" rate**, blocked chat messages, and
**distress alerts sent versus acknowledged**.

### 5.2 Routing

| Signal | Goes to |
| --- | --- |
| A 9.2 target missed | The on-call engineer, `ONCALL_ALERT_WEBHOOK` |
| **A distress alert unacknowledged** | **The super admin**, `SUPER_ADMIN_ALERT_WEBHOOK` |
| Circuit breaker state change | On-call |
| AI spend approaching the ceiling | **Before** it is reached (PRD 9.7) |
| Moderator queue depth | On-call |

### 5.3 Thresholds are unset

PRD 14.3: "Still to set from the first baseline run: the confidence cut-offs and the alert thresholds."
HLD section 15 item 4 carries it.

Dashboards therefore ship with panels and **no target lines**, and alerts ship **disabled** with their
queries written and tested. Turning one on after the baseline run is a one-line change. A guessed
threshold either pages constantly or never, and both teach the team to ignore alerts.

### 5.4 Langfuse traces hold ids, not words

`LANGFUSE_TRACE_PII=false`. A trace carries the call name, model, prompt version, latency, cost and
checker result. Reconstructing what someone asked from the traces is not possible, which is the point
(PRD 10.5).

Tracing is **fire and forget**: a dead tracing endpoint never slows or fails a user request.

---

## 6. Security

| Control | Implementation |
| --- | --- |
| In transit | TLS 1.2+ everywhere, HSTS, no mixed content |
| At rest | RDS, ElastiCache and S3 encrypted with KMS |
| ID images | SSE-KMS, private bucket, **no public read policy exists** |
| Secrets | Secrets Manager, injected at runtime. Never in an image, never in the repo |
| Least privilege | One IAM role per service, scoped to the resources it names (PRD 9.4) |
| Super admin | One role, full access, **and every action logged like any other** (PRD 9.4) |
| Audit log | Append-only. No update or delete policy for any role |
| Database access | Through the app server. No human connects to production except via a break-glass role that is itself logged |
| RLS | Enabled on all 45 tables, as defence in depth against a leaked client key |
| Client grants | `anon` and `authenticated` hold **SELECT only**, so a leaked key cannot write |

### 6.1 The escalation path that was closed

RLS filters rows, not columns. With `UPDATE` granted to `authenticated`, a leaked key plus the
`users_update_self` policy would let someone set their own `staff_role = 'super_admin'`: the row is
theirs, so the policy passes. Revoking the write privilege removes the path. The row policies stay in
place so granting a write back for one table later is a one-line change with the rules already tested.

---

## 7. CI gates

`.github/workflows/ci.yml`, in order. Each is blocking.

| Gate | Blocks on |
| --- | --- |
| Docs | A missing required document; a broken relative link in any markdown file |
| Typecheck | Any error, both tiers, against the shared schema package |
| Lint | Any error. Includes **`rules/` importing from `ai/`** and **a cross-import inside `ai/calls/`** |
| Unit | **100% branch on `rules/`, `ai/verify/` and the confidence computation.** 85% lines elsewhere |
| Component | 85% lines on `components/` |
| Integration | Testcontainers Postgres and Redis. One allow and one deny per guard, per endpoint |
| Build | Both tiers; the frontend bundle budget |
| End to end | Playwright, Chromium, WebKit, Firefox, at 390 px and 1280 px. All 16 PRD journeys |
| Accessibility | axe on every route at both widths. **Zero serious or critical** |
| AI evals | On any change under `ai/`, `prompts/`, `rules/` or a model id, and nightly on `main`. **A failing trap or red-team case blocks the merge** |

### 7.1 The SQL gate that does not exist yet

`supabase-schema.sql` has **not been executed**. It was written without a Postgres instance available and
checked structurally only: balanced dollar-quoting, every referenced table and enum defined before use, a
trigger for every `updated_at` column, every table covered by a policy, and no policy reading the table it
protects.

**Add this gate before the first migration lands:** a CI job that applies the file to a fresh
`pgvector/pgvector:pg16` container with PostGIS, then runs `rls.spec.ts` against it. Until that job is
green, the file is reviewed-but-unproven.

---

## 8. Deployment

| Property | Choice |
| --- | --- |
| Strategy | Rolling, with health checks. No blue-green in the MEP: one region, modest traffic |
| Migrations | **Forward-only**, applied before the new containers take traffic, via `DIRECT_DATABASE_URL` because pgbouncer breaks DDL in transaction mode |
| Backwards compatibility | Every migration must leave the previous app version working, so a rollback does not need a down-migration |
| Rollback | Previous container image. **Prompt versions roll back independently in Langfuse** |
| Secrets rotation | Quarterly, and immediately on any suspected exposure |

### 8.1 Backups and disaster recovery, within India

| | |
| --- | --- |
| Database | Automated daily snapshots plus point-in-time recovery, 30 days, **in ap-south-1** |
| Object storage | Versioning on, cross-AZ, **not cross-region** |
| Restore drill | Quarterly, timed, into a scratch environment |
| RPO / RTO | 15 minutes / 4 hours, consistent with 99.5% |

Cross-region backup is the standard recommendation and is **not available here**: a copy outside India
would breach PRD 9.1. The compensating controls are point-in-time recovery, multi-AZ, and a drill that is
actually run.

---

## 9. Cost control

| Lever | Mechanism |
| --- | --- |
| AI spend | Per-call cost in Langfuse; a per-user daily ceiling that alerts **before** it is reached (PRD 9.7) |
| Prompt caching | The stable prefix is the guardrail block, the voice block and the instructions. A `cache_read_input_tokens` of zero across repeated requests is an **alert**, not a curiosity |
| Google Places | Field masks chosen per call; review fields only on S9; Redis cache; a per-SKU daily ceiling against the free allowances |
| Web search | About $5 per 1,000. Cached per area per day |
| WhatsApp | Per-conversation charges, budgeted per user |
| Compute | Fargate scaled on CPU and queue depth, with a floor of two tasks per service for AZ coverage |

The AI cost ceiling itself is set in production readiness, which is one of the PRD's two missing sections
(HLD section 15 item 8).

---

## 10. Tests and checks

| Check | Asserts |
| --- | --- |
| `terraform validate` plus a plan review | No resource outside ap-south-1 |
| `egress-allowlist.spec.ts` | An outbound client for an unlisted host fails the build |
| `secrets-scan` | No credential in the repository history |
| `migration-compat.spec.ts` | The previous app version works against the new schema |
| `retention.spec.ts` | The 30-day erasure, the one-year report retention, the 90-day history filter, saved picks exempt |
| `rls.spec.ts` | With an anon key, every table returns only the acting user's rows; `private_attributes` returns nothing |
| `escalation-grant.spec.ts` | A client role cannot set `staff_role` or `lanterns` |
| `audit-append-only.spec.ts` | No role can update or delete an audit row |
| `restore-drill` | Quarterly, timed, documented |
| `schema-apply` (**to be added**) | The schema file applies cleanly to a fresh Postgres 16 with pgvector and PostGIS |
