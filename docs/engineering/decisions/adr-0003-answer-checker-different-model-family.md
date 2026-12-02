# ADR-0003 — The answer checker uses a different model family from the writers

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering, Product
- **Supersedes / superseded by:** —

## Context

**PRD 8.1** states flatly that Ally never makes anything up. **PRD 10.2** puts an answer checker, an LLM
as a judge, in front of every answer, pick and plan. **PRD 10.4** specifies the checker as "an LLM as a
judge from a different model family than the writers, so the two don't share blind spots."

The temptation is obvious. Using the same model for both calls means one provider, one SDK, one set of
rate limits, one prompt-caching namespace, and a cheaper bill. It is the path of least resistance, and it
quietly defeats the purpose of having a checker at all: a model asked to verify its own output shares the
same training distribution, the same failure modes and the same confident blind spots.

## Decision

The **answer checker runs on a different model family from whichever family the writers run on.** With
the writers on Claude Opus 5, the checker is a non-Anthropic frontier model, chosen by a bake-off against
the trap set and pinned by exact version.

Three rules follow, and they are enforced in code and configuration, not left to discipline:

1. **Configuration validates the invariant at boot.** The app server reads a writer provider and a
   checker provider. If they resolve to the same family, startup fails with an explicit error. The
   invariant cannot be broken by an environment variable edit.
2. **The writers' fallback provider is constrained by the same rule.** PRD 5.7 asks for a second AI
   provider as a fallback. If a writer fails over to a family that happens to be the checker's family,
   the invariant silently breaks at exactly the moment the system is already degraded. The fallback list
   therefore excludes the checker's family.
3. **The checker has no fallback provider.** If the checker is unavailable, nothing is shown. The product
   already has the right behaviour for this: "I'm not sure" and an offer to ask locals. Serving an
   unchecked answer is worse than serving no answer, which is the whole premise of PRD 8.1.

## Consequences

**Good.** Writer and checker fail differently, which is the only reason a checker adds assurance. Two
providers also means a genuine outage of one does not take the whole answer path down, it degrades it to
the "not sure" path. The bake-off produces a measured basis for the choice rather than a preference.

**Bad.** Two provider contracts, two SDKs, two sets of rate limits and two billing lines. No prompt-cache
sharing between writer and checker. The 5-second budget must accommodate a second provider's latency,
which is why the checker gets 1,200 ms of the budget and a 512-token output cap.

**Accepted risk.** The checker becomes a hard dependency of every user-visible generation. Its
availability is therefore a first-class alert, and its latency is a tracked percentile, not an average.

## Open

Which non-Anthropic model is item 9 in the open-items list in the HLD. It needs a bake-off against the
trap set from PRD 14.3, scored on catching ungrounded claims rather than on general capability. Blocking
M8 until that runs is correct; shipping the checker on the writers' family as a stopgap is not.
