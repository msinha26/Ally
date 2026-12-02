# Ally

An AI companion that helps a newcomer to any city settle in, build a routine and feel they belong within
their first 90 days.

Ally learns who you are, guides you step by step through the first month, and connects you with
ID-verified people nearby for honest local advice and, when you want it, company. It is not a listings
site, a housing platform, a social feed or a dating app.

One responsive web app for phone, tablet and laptop. Nothing to install.

## Status

**The app runs.** All 20 screens are built in `src/frontend/`, responsive across phone, tablet and
laptop, with 165 tests passing. The ten model calls and every outside API are stubbed; the product's
fixed rules, its grounding enforcement, matching, chat moderation and the consent gates are real.

```bash
cd src/frontend && npm install && npm run dev
```

Then open <http://localhost:3100>. What is real and what is stubbed is set out in
[`src/frontend/README.md`](src/frontend/README.md).

## What is in this repository

```
docs/product/        The PRD, its changelog and known defects, the HHH evaluation sheet
docs/design/         Design spec, design guidelines, 20 screen mockups, asset placeholders
docs/engineering/    The high-level design, decision records, and the LLD plan
docs/specs/          19 implementation specs, the SQL schema and the OpenAPI contract
src/frontend/        Next.js web app — built, all 20 screens
src/backend/         NestJS app server — not started
tests/               165 passing unit and behaviour tests
```

Start with [`CLAUDE.md`](CLAUDE.md) for orientation, then
[`docs/engineering/hld/engineering-doc.md`](docs/engineering/hld/engineering-doc.md) for anything
technical.

The clickable prototype of all 20 screens, in both laptop and phone layouts, is
[Ally — screens and navigation](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f).
Press Play on S1 and tap through.

## Planned stack

Next.js 15 and React 19 on the front, NestJS on Node 22 behind it, PostgreSQL 16 with pgvector and
PostGIS, Redis with BullMQ, and Langfuse for AI observability. Ten discrete AI calls, each started by the
app server at a fixed step, with a separate answer checker in front of everything a person sees.

Everything runs in a single AWS region in India. That is a hard requirement, not a preference. See
[ADR-0002](docs/engineering/decisions/adr-0002-india-only-single-region.md).

## Setup

Node 22 or later, and nothing else, to run the app as it stands:

```bash
cd src/frontend && npm install && npm run dev   # http://localhost:3100
npm run build                                    # production build
node --test ../../tests/unit/rules.test.ts ../../tests/integration/behaviour.test.ts
```

Wiring the real backend additionally needs Docker for Postgres and Redis, and credentials for Google
Maps Platform, a web search provider, a speech-to-text provider, the WhatsApp Business Platform, an
email provider, and two model providers. Every variable is listed in [`.env.example`](.env.example).

## How work on this project runs

1. The PRD is the source of record. If a requirement is ambiguous or conflicts with the constitution in
   PRD section 8, **stop and ask. Do not guess.**
2. The high-level design is authoritative for architecture. No implementation starts until it is approved.
3. Low-level designs come next, one per module, in the order given in
   [`docs/engineering/lld/README.md`](docs/engineering/lld/README.md).
4. Nine items are open and blocking the MEP test, listed in HLD section 15 with an owner each.

## Licence

Not yet determined.
