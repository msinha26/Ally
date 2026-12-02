# PRD changelog

Revision history for `prd.md`. Add a row whenever the PRD changes, newest first, and say what it means
for the engineering doc so downstream work does not drift silently.

| Date | PRD version | Change | Impact on `../engineering/hld/engineering-doc.md` |
| --- | --- | --- | --- |
| 2026-12-01 | 0.9 (file) / 0.1 (stated) | Converted `Ally_PRD_draft_v0.9.docx` to markdown and placed under `docs/product/`. No content changed. | None. The HLD was written from this conversion. |
| 2026-11-22 | 0.1 | Draft as supplied: sections 1–14, built section by section with PM sign-off. | Baseline. |

## Changes requested after the PRD was drafted

These came from the PM while reviewing the built screens. The code and the specs
follow them; **the PRD does not yet**, and needs updating.

| Date | Change | Conflicts with |
| --- | --- | --- |
| 2026-12-01 | Five onboarding questions are mandatory: name, new-or-settled, where from, when arrived, tell us about yourself | **R-03**, "every question skippable". See [`../specs/onboarding-and-profile.md`](../specs/onboarding-and-profile.md) section 0.1 |
| 2026-12-01 | "Tell us something about yourself" moves to question 3 and its answer suppresses up to seven later questions | Nothing. Extends Journey 1 step 8 |
| 2026-12-01 | "How easily do you talk to new people" becomes four labels instead of a 1-to-5 scale | Nothing |
| 2026-12-01 | "Absolute nos" reworded to "Anything you dislike and would never want Ally to suggest?" | Nothing. The stored field is unchanged |
| 2026-12-01 | Welcome screen leads with personalisation | Nothing. Strengthens PRD 4.7's "fit over volume" |
| 2026-12-01 | Home splits into a curated rail (Essentials, then Based on what you told us) and a progress rail (plan, last question, history) | Nothing. PRD 7.2 S7 lists the contents, not the arrangement |
| 2026-12-01 | A Home prompt to connect WhatsApp, email and Google Calendar, in the same pattern as the verification item | Nothing. Makes R-21's channels and R-25's calendar reachable; each stays a separate grant per PRD 8.7 |

## Known inconsistencies in the supplied draft

These are defects in the PRD itself, carried here rather than silently fixed, because only the PM can
resolve them.

1. **Version numbers disagree.** The filename says v0.9, the document header says Version 0.1, and the
   HHH sheet says v0.1 dated December 2026 against the PRD's own date of 22 November 2026.
2. **Two sections are cited but missing.** The document ends at section 14. **Section 15, production
   readiness gates**, is referenced twice, including in the MEP's own exit criterion ("ready for a wider
   launch only when it passes the production readiness gates"). **Section 16, the launch plan**, is
   referenced five times. Sections 17 (pricing / who pays) and 18 (music and streaming provider) are also
   referenced as open questions. None of them exist.
3. **A referenced file is absent.** PRD 14.2 points to `claude/ally-hhh-evaluation.md`. That folder does
   not exist; the readable copy is at `ally-hhh-evaluation.md` in this folder.
4. **The design system file is absent.** PRD 7 refers to `ally-design.md` "in the project". It was never
   supplied. `../design/design-guidelines.md` is reverse-engineered from the canvas stylesheet instead.
5. **The front-matter cross-reference is wrong.** The header says "if a requirement conflicts with the
   constitution (section 6), stop and ask". The constitution is section 8; section 6 is MEP features.
6. **Requirement IDs are out of sequence.** In 6.3, R-35 (invite a friend, P0) is listed before R-34
   (festival get-together, P1), because R-34 sits under the Phase 1 heading at the end of the table. The
   priorities are right; the numbering reads as a gap.
7. **Appendices A and B are cited throughout but not included** in the supplied document.
