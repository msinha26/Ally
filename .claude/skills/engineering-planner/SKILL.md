---
name: engineering-planner
description: >
  Acts as a Senior Software Architect to transform a Product Requirements Document (PRD)
  into an implementation-ready Engineering Specification Document, and to scaffold the repo
  folder structure (CLAUDE.md, skills, PRD, HLD, LLD, design specs/guidelines, logos/favicon,
  mock screens, source code) for pushing to GitHub. Use whenever a user provides a PRD,
  product brief, feature request, or requirements document to turn into a technical
  engineering spec, or says things like "write an engineering spec", "create a technical spec
  from this PRD", "turn this into an engineering document", "I need an engineering spec before
  we start building", "generate a spec from my requirements", "set up the repo/project
  structure", "organize the docs and assets folder", or "what do we need to build this".
  Always use before implementation begins — the output is the foundation an AI coding agent
  or developer uses to build the app without re-reading the PRD.
---

**Frontend:** Next.js (fixed — do not ask about frontend framework).

---

## Input

A PRD (Product Requirements Document) provided by the user — pasted text, a file path, or an uploaded document.

---

## Steps

1. **Analyze** the PRD — extract functional requirements, non-functional requirements, and gaps.
2. **Scaffold** the repository folder structure (see "Repository Folder Structure" below) so every artifact — CLAUDE.md, skills, PRD, HLD, LLD, design spec, design guidelines, logos/favicon, mock screens, source code — has one canonical, discoverable home before anything is written into it.
3. **Generate** `docs/engineering/hld/engineering-doc.md` (high-level architecture doc) inside that structure.
4. **Place or stub** any other artifacts already provided or requested in the same conversation (PRD, design spec, design guidelines, logos/favicon, mock screens) into their designated folders below, rather than leaving them loose at the project root.

---

## Repository Folder Structure

Before generating the engineering doc, create (or verify) this structure at the project root. This is the canonical layout every artifact must live in — nothing product-, design-, or engineering-related should sit loose at the repo root. It is designed to be pushed to GitHub as-is.

```
project-root/
├── CLAUDE.md                          # Root project context/instructions for Claude — stack, conventions, links to key docs below
├── README.md                          # Human-facing project overview, setup, and run instructions
├── .gitignore
│
├── .claude/
│   └── skills/                        # Project-local Claude skills (this skill, plus any others), one folder per skill
│       └── engineering-planner/
│           └── SKILL.md
│
├── docs/
│   ├── product/
│   │   ├── prd.md                     # Product Requirements Document (source input to this skill)
│   │   └── changelog.md               # PRD revision history, if the PRD evolves
│   │
│   ├── design/
│   │   ├── design-spec.md             # Visual/interaction design spec (screens, states, flows)
│   │   ├── design-guidelines.md       # Design system: typography, color, spacing, component rules
│   │   ├── mockups/
│   │   │   └── screens/               # Mock screens, one file/folder per page or flow (e.g. login.png, dashboard.png)
│   │   └── assets/
│   │       ├── logos/                 # Logo source + exported variants (svg, png @1x/2x/3x)
│   │       └── favicon/               # favicon.ico + favicon-*.png / site.webmanifest
│   │
│   └── engineering/
│       ├── hld/
│       │   └── engineering-doc.md     # High-Level Design — the output of this skill (sections 1–14 below)
│       ├── lld/
│       │   └── <module-or-service>-lld.md   # Low-Level Design, one file per module/service (created downstream of the HLD)
│       └── decisions/
│           └── adr-XXXX-<slug>.md     # Architecture Decision Records, numbered sequentially
│
├── src/                                # Application source (populated once implementation begins)
│   ├── frontend/                       # Next.js app
│   └── backend/                        # API/services
│
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
│
└── .github/
    └── workflows/                      # CI/CD pipelines (lint, test, build, deploy)
```

**Rules for this structure:**
- `docs/engineering/hld/engineering-doc.md` is always the exact output path for this skill's generated document — do not rename or relocate it.
- Every subsequent artifact type has exactly one home: PRD → `docs/product/`, design spec/guidelines/mockups/logos/favicon → `docs/design/`, LLDs and ADRs → `docs/engineering/lld/` and `docs/engineering/decisions/` respectively.
- If the user's PRD or conversation already contains design assets (logos, favicon, mockup images) or a separate design spec, save them into the matching `docs/design/` subfolder rather than leaving them wherever they were uploaded, and reference their paths from the engineering doc instead of duplicating content.
- `CLAUDE.md` at the root should be created or updated to briefly point to `docs/product/prd.md`, `docs/design/`, and `docs/engineering/hld/engineering-doc.md` so any Claude session picks up full context immediately.
- If the project already has a different structure in place, adapt folder names minimally to fit it, but preserve this logical grouping (product / design / engineering / source / tests / CI) rather than flattening everything into one folder.

---

## Output: `docs/engineering/hld/engineering-doc.md`

Write this file with these sections in order:

1. **Executive Summary** — project name, business goal, problem statement, target users, success criteria
2. **Product Scope** — in scope / out of scope / future enhancements
3. **User Personas** — user types, responsibilities, permissions, primary workflows
4. **User Flows** — every major journey (signup, login, dashboard, AI chat, file upload, search, payments, admin) using the format:
   ```
   User Action → Frontend Behavior → Backend Processing → Database Interaction → System Response
   ```
5. **Frontend Architecture** — Next.js stack (UI lib, state management, routing strategy), UX states (loading/empty/error/responsive/a11y), page and component hierarchy
6. **Backend Architecture** — stack, core systems (auth, authz, business logic, validation, middleware, error handling), service interaction diagram
7. **Database Design and schema** — per table: purpose, columns + types, relationships, constraints, indexes
8. **AI Architecture** *(only if AI features exist)* — LLM provider, model, prompt strategy, context/memory, token limits, rate limiting, cost controls, fallback
9. **API Specification** — per endpoint: method, path, purpose, auth required, request schema, response schema, validation rules, error responses
10. **Feature Breakdown** — Phase 1 (MVP), Phase 2, Phase 3 — each with: feature description, acceptance criteria, dependencies
11. **Folder Structure** — production-ready directory layout for `src/frontend/` and `src/backend/` with purpose annotations, nested inside the repo-wide "Repository Folder Structure" already scaffolded above (do not redefine `docs/`, `.claude/`, or root-level files here — just expand `src/`)
12. **Naming Conventions** — files, folders, components, hooks, services, APIs, DB tables, env vars, config files — with examples
13. **Testing Strategy** — unit, integration, and E2E with recommended frameworks and coverage targets
14. **Specs to Implementation Mapping** — for each spec, list the corresponding implementation files and the full flow from spec to code

---

## Requirements

- No vague statements — every section must be concrete and actionable
- Include Mermaid or ASCII diagrams where architecture benefits from visual representation
- `engineering-doc.md` is the authoritative reference; no implementation begins until it is approved
- The repository folder structure (CLAUDE.md, `.claude/skills/`, `docs/product/`, `docs/design/`, `docs/engineering/hld|lld|decisions/`, `src/`, `tests/`, `.github/workflows/`) must exist before or alongside the engineering doc, and section 11 must be consistent with it rather than proposing a conflicting layout
- Any PRD, design spec, design guidelines, logos, favicon, or mock screens present in the conversation should be saved into their designated `docs/` subfolder (not left at the repo root) so the whole set of artifacts is ready to commit and push to GitHub as one coherent structure

---


