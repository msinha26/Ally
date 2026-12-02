# Ally — project context

Ally is an AI companion that helps a newcomer to any city settle in, build a routine and feel they belong
within their first 90 days. One responsive web app for phone, tablet and laptop. Launch market is India.

**The app is built and runs.** All 20 screens, responsive across phone, tablet and laptop, in
`src/frontend/`. Start it with `cd src/frontend && npm run dev`, then open <http://localhost:3100>.
The ten model calls and every outside API are stubbed; the fixed rules, the grounding ledger, matching,
chat moderation and the consent gates are real. See [`src/frontend/README.md`](src/frontend/README.md).

## Read these first

| Document | What it is |
| --- | --- |
| [`docs/product/prd.md`](docs/product/prd.md) | The PRD, sections 1–14. **The source of record for every requirement.** Requirements carry IDs: `R-xx` and `US-xx` |
| [`docs/engineering/hld/engineering-doc.md`](docs/engineering/hld/engineering-doc.md) | **The high-level design. Start here for anything technical.** Architecture, schema, API, phases, open items |
| [`docs/design/design-spec.md`](docs/design/design-spec.md) | Screen-to-route mapping, navigation model, shared states |
| [`docs/design/design-guidelines.md`](docs/design/design-guidelines.md) | Colour, type, spacing, components, accessibility |
| [`docs/engineering/decisions/`](docs/engineering/decisions/) | Five ADRs covering the choices most likely to be questioned |
| [Ally — screens and navigation](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f) | The clickable prototype. Press Play on S1 |

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 15 App Router, React 19, TypeScript strict, Tailwind, Radix, TanStack Query, Zustand |
| Backend | NestJS on Node 22, REST plus Socket.IO |
| Data | PostgreSQL 16 with pgvector and PostGIS, Redis with BullMQ, S3-compatible storage |
| AI | Claude Opus 5 for the writers, Claude Haiku 4.5 for classification, a different model family for the answer checker |
| Observability | Langfuse, self-hosted |
| Hosting | AWS ap-south-1 (Mumbai) only, containers. **Not a global edge platform** |

## Rules that are not negotiable

These come from the PRD's constitution, section 8. A change that breaks one of them is wrong even if it
passes review. Each has a test named after it.

1. **Nothing is stated without a fetched source.** Every fact traces to a `source_fetches` row for that
   request. Code fills in distances, hours, prices, ratings, phone numbers and links; the model writes
   only the words around them. A pick cannot be stored without a distance and a reason, because the
   database refuses it.
2. **The answer checker runs before anything is displayed**, on a different model family from the
   writers. Two failures become "I'm not sure" plus an offer to ask locals. Never a guess.
3. **Gender and age group are never shown to anyone**, including moderators. They live in
   `private_attributes` and are never selected into a response.
4. **Ally never shares a phone number, email or exact location.** Map pins sit at neighbourhood
   centroids. Only the owner can disclose their own number, as chat text.
5. **Notifying locals, writing to a calendar and making a public summary visible each need an explicit
   yes.** One consent never implies another.
6. **Fixed rules live in code, never in a prompt** (`src/backend/src/rules/`). 20 km, same city always for
   company, opt-in only, helper limits, broker labels, Lanterns on a yes only, 14-day verification,
   6-hour moderation SLA. 100% branch coverage, build-blocking.
7. **Distress never gets an outing.** Tele-MANAS 14416 and 112, and the moderator is alerted.
8. **No listings, no scraping, no commission, no ads, no paid placement.** Ally is not a dating app, a
   housing platform or a social feed.
9. **Not multi-agent.** Every AI call is started by the app server at a fixed step. No call starts
   another. See ADR-0004.
10. **All stored data stays in India.** See ADR-0002.

When rules conflict, the PRD's order decides: **safety, privacy and consent, honesty about sources,
the person's preferences, then helpfulness and speed.**

## Conventions

Full set in HLD section 12. The ones that bite:

- `snake_case` plural tables; `camelCase` in the API, mapped at the boundary.
- Money as `_minor` integer plus a `currency` column. Never a float.
- An AI call's file is named exactly as the PRD names the call, so a PRD diff is obvious in the code.
- Nothing is named `gender` or `age` outside `private_attributes` and the one matching predicate that
  reads it. A grep for either term is a privacy review.
- `rules/` may not import from `ai/`.

## If a requirement is ambiguous

The PRD says it directly: **stop and ask; do not guess.** Nine known-open items are listed in HLD
section 15, with an owner each. Known defects in the PRD itself are in
[`docs/product/changelog.md`](docs/product/changelog.md), including two sections that are cited but do not
exist.

## Skills used on this project

| Skill | What it produced |
| --- | --- |
| `prd` and its section sub-skills | `docs/product/prd.md` |
| `create-design-skill` | Intended to produce `ally-design.md`. **Never supplied**; `docs/design/design-guidelines.md` is reverse-engineered from the canvas stylesheet in its place |
| `create-final-ui-screens` | The 20 screens on the canvas |
| `engineering-planner` | This file, the repository structure, and the HLD. Local copy in `.claude/skills/` |
| `implementation-specs` | The 19 specs in `docs/specs/`, including `supabase-schema.sql` and `openapi.yaml` |
| — (direct build) | The app in `src/frontend/`, and the tests in `tests/` |

## Artifact status

| Artifact | Status |
| --- | --- |
| PRD | Drafted, sections 1–14. Sections 15 and 16 are cited but missing |
| Business case, market research | In the PRD; Appendices A and B are cited but not included |
| HHH evaluation sheet | Drafted, 19 questions, v0.1. Ground truth is TBD |
| Screens and prototype | 20 screens, both widths, clickable |
| Design guidelines | Derived from the canvas stylesheet, not from a supplied design system |
| Logo and favicon | **Do not exist.** See the READMEs in `docs/design/assets/` |
| High-level design | Written, awaiting approval |
| Low-level designs | Not started. Nine planned, order in `docs/engineering/lld/README.md` |
| Prompts | Not written. Ten planned, one per AI call |
| Frontend app | **Built.** 20 screens, 22 routes, 105 kB shared JS, responsive at three widths |
| Tests | **165 passing.** `node --test tests/unit/rules.test.ts tests/integration/behaviour.test.ts` |
| App server, database, integrations | Not started. Stubbed in `src/frontend/lib/store.ts` |
