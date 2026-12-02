# ADR-0004 — Fixed-step orchestration, not a multi-agent system

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering, Product
- **Supersedes / superseded by:** —

## Context

Ally makes ten distinct AI calls. A fashionable way to build that is an agent loop: give a model the
tools and let it decide which calls to make, in what order, and when to stop.

**PRD 10.2 forecloses it, in terms that leave no room for interpretation:** "These are separate calls,
each started by the app server at a set step. This is not multi-agent: no AI decides on its own to hand
work to another AI."

The PRD has good reasons, stated elsewhere in it. **PRD 9.2** gives an answer 5 seconds end to end; an
agent that decides its own number of hops has no bounded latency. **PRD 8.7** draws an autonomy boundary
where notifying locals, writing to a calendar and sharing a number all require the person's explicit yes;
a model that can choose its next action can choose to cross that line. **PRD 8.1** requires that every
output be checked before display; a loop that produces intermediate outputs has no single point to check.

## Decision

**The app server is the orchestrator. Every AI call is started by code at a predetermined step. No call
may start another.**

Concretely:

- The request router classifies, and **returns a label**. It does not call the writer. The orchestrator
  reads the label and decides.
- The Answer writer and Picks writer may look things up in maps data and checked content while they work,
  which PRD 10.2 permits. Those are **tool calls within one AI call**, not delegation to another AI call.
- Matching is not an AI call at all. It is fixed rules followed by a vector similarity ranking.
- The answer checker is started by the orchestrator after a writer returns, and its verdict goes back to
  the orchestrator, not to the writer. The single retry is the orchestrator re-invoking the writer with
  the checker's reason.

Structurally, `modules/ai/calls/` contains one file per call, and **no file in it may import another**.
That is a lint rule, not a convention.

## Consequences

**Good.** The latency budget is a fixed sum of known steps, which is what makes the 5-second target
defensible. Every path through the system is enumerable, so every path can be tested. There is exactly
one place where a user-visible generation passes the checker. The autonomy boundary is enforced by
control flow rather than by asking a model to respect it. Traces in Langfuse are flat and readable
instead of being a tree of uncertain depth.

**Bad.** New behaviour means new orchestration code, not just a new tool description. Cases a developer
did not anticipate are not handled gracefully by a model improvising; they fall to the "not sure" path.
Some genuinely open-ended user intents will be served less fluently than an agent would serve them.

**Accepted trade.** Fluency is not what this product trades on. PRD 8.4 puts helpfulness and speed last
in the priority order, behind safety, privacy and honesty. Fixed-step orchestration is how that ordering
becomes real.

## When to revisit

Revisit only if an agentic loop can be shown to satisfy all four of: a bounded worst-case latency inside
the PRD 9.2 target, a single checkpoint through which every user-visible output passes, a hard
guarantee that no consent-requiring action can be taken without the person's yes, and traces an auditor
can follow. Until all four hold, this decision stands.
