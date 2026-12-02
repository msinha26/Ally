# Low-level designs

Empty for now. LLDs are written **after** the high-level design is approved, one file per module, named
`<module>-lld.md`.

An LLD takes one module from the HLD and settles everything a developer would otherwise have to decide
alone: exact function signatures, the ranking or scoring formula, tie-breaks, state machines, retry and
backoff specifics, cache keys and TTLs, the prompt text, and the error taxonomy.

## Write them in this order

Each unblocks the next, so the order is not arbitrary.

| # | File | Must settle |
| --- | --- | --- |
| 1 | `grounding-lld.md` | Source id allocation, cache keys and TTLs, the code-substitution contract, what "fetched for this request" means precisely |
| 2 | `answer-checker-lld.md` | The per-fact checklist, the fail taxonomy, the retry prompt, the model bake-off and its scoring |
| 3 | `matching-lld.md` | Ranking, tie-breaks, fan-out size, dedupe for "Show me different people", the no-match path, the women-only predicate |
| 4 | `chat-lld.md` | Socket protocol, persist-before-deliver, the content-check budget, strike handling, the degraded mode |
| 5 | `moderation-lld.md` | Queue ordering, consent-gated access, the action state machine, audit record shape |
| 6 | `scheduler-lld.md` | Per-user next-run computation, learned timing, WhatsApp templates, the fallback chain, the no-repeat rule |
| 7 | `profile-lld.md` | Field extraction, learning writes, embedding refresh triggers, the edit path |
| 8 | `plan-lld.md` | Content model, ordering, re-rank triggers and their user-visible notes, staleness handling |
| 9 | `data-residency-lld.md` | Region pinning, egress allowlist, backups, disaster recovery within India, the DPDP obligation mapping |

## What belongs here rather than in the HLD

The HLD says a pick is ranked by fit, purpose, practical fit, evidence, mood and what Ally has learned.
The LLD gives the weights, the tie-break, and what happens when two picks score identically.

The HLD says the checker verifies every fact against its source. The LLD gives the checklist, the exact
prompt, and the taxonomy of failure reasons that the retry receives.

If a developer reading the HLD would have to invent something, it belongs in an LLD.
