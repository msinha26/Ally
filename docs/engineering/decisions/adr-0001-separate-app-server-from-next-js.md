# ADR-0001 — A separate app server, not Next.js route handlers alone

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering
- **Supersedes / superseded by:** —

## Context

The frontend framework is fixed as Next.js. Next.js route handlers and server actions could, in
principle, carry the whole backend, which would be one deployable and one language.

Four requirements in the PRD push against that:

1. **PRD 10.1** makes the app server the only tier that talks to models and outside tools, and the only
   holder of secrets. It also says the app server "starts every AI call at a set step", which is an
   orchestration role.
2. **PRD 9.2** requires chat messages delivered within 2 seconds, each having passed a synchronous
   content check. That is a long-lived WebSocket connection with a moderation hop on the hot path.
3. **PRD 10.1** requires a scheduler that sends check-ins, reminders and reports at each person's chosen
   time and channel, plus inbound WhatsApp and email webhooks.
4. **PRD 9.2** gives an answer a 5-second budget covering a writer call and a checker call. That budget
   has to be measured and defended somewhere stable.

Serverless route handlers are a poor fit for persistent WebSocket connections and for a scheduler that
must hold per-user state, and a request-scoped runtime makes a shared latency budget hard to reason about.

## Decision

A **separate NestJS app server** alongside the Next.js web app, both in TypeScript, sharing Zod schemas
through `src/shared/`.

Next.js owns rendering, routing, session cookies and the OAuth handshake. It calls the app server over
REST. The app server owns everything else: AI orchestration, grounding, matching, the chat gateway, the
scheduler, moderation, and every outbound integration.

NestJS specifically, rather than a thinner framework, because the system is a set of orchestrated steps
with many injected collaborators — ten AI calls, eight tools, seven services — and module boundaries plus
testability matter more here than minimal ceremony.

## Consequences

**Good.** Secrets live in one tier, which is what PRD 10.1 asks for and is easy to audit. WebSockets and
BullMQ run in a long-lived process that suits them. The AI orchestrator is a unit-testable service rather
than scattered handlers. The two tiers scale on different curves: the web app on page traffic, the app
server on AI and chat load. The fixed rules module can be structurally isolated from the AI module.

**Bad.** Two deployables instead of one. A network hop between tiers, costing a few milliseconds of the
5-second budget. Some duplication of types, mitigated by `src/shared/` being the single source of contract
truth.

**Accepted risk.** The team must keep the shared schema package genuinely shared. If it drifts, the hop
becomes a source of contract bugs. CI typechecks both tiers against the same package to prevent that.

## Alternatives considered

- **Next.js alone.** Rejected: no good home for the WebSocket gateway or the scheduler, and secrets
  would be spread across route handlers.
- **Next.js plus small purpose-built workers.** Rejected: the orchestration logic would still have to
  live somewhere, and splitting it between handlers and workers makes the latency budget untraceable.
- **A different language for the backend, such as Python for the AI work.** Rejected: it would duplicate
  validation schemas across languages for no gain. The AI work here is orchestration and schema
  validation, not numerical computing.
