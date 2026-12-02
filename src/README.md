# Source

| Folder | State |
| --- | --- |
| `frontend/` | **Built.** All 20 screens, responsive across phone, tablet and laptop, plus the moderator console. See [`frontend/README.md`](frontend/README.md) for how to run it and what is real versus stubbed |
| `backend/` | **Not started.** The NestJS app server: AI orchestration, grounding, matching, the chat gateway, the scheduler, moderation, and every outbound integration. Its logic currently lives in `frontend/lib/store.ts` behind Server Actions, with function boundaries matching the endpoints in `docs/specs/openapi.yaml` |
| `shared/` | **Not started.** Zod schemas, types, enums and constants for both tiers. Types currently live in `frontend/lib/types.ts` |

The full layout, with a purpose annotation per folder, is HLD section 11. Three structural rules matter
more than the tree:

1. **`backend/src/rules/` may not import from `backend/src/ai/`.** A fixed rule can never be influenced
   by a model's output. This is the structural expression of PRD 8.5, and it is a lint rule.
2. **Only `ai/providers/` and `grounding/providers/` may hold outbound API clients.** Any other module
   reaching an external service is a review failure, because PRD 10.1 makes the app server the sole tier
   that talks to models and tools, through those two doors.
3. **`shared/` holds no logic**, so either tier can import it without pulling a runtime.

Build order follows dependency rather than priority: accounts and consent, then the profile, then the
grounding substrate and the answer checker, and only then the features people see. HLD section 10.1 gives
the 29 MEP items with their dependencies.
