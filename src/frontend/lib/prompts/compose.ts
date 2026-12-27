/* ===========================================================================
   Prompt composition (PRD 12.3, 12.6): one versioned prompt file per call,
   with the guardrail and voice blocks stored once and composed into every
   prompt. A prompt file that does not carry both placeholders is not sent.

   The seven parts of PRD 12.3, in order, are the contract:
     Role → Goal → Instructions → Constraints → Guardrails → Voice →
     Examples → Output structure.
   Files are named <call-name>.v<n>.md and are NEVER edited in place - a
   change is a new version (PRD 12.8). The composer only reads; it is the
   route's job to send the result and the sanitizer's job to judge the
   reply.

   If any file cannot be read or a placeholder has no block to fill it, the
   composer throws and the caller (the /api/clarify route) falls back to the
   deterministic pass: a half-prompt is never sent to a model.
   =========================================================================== */

import { readFileSync } from "node:fs";
import { join } from "node:path";

export const GUARDRAILS_FILE = "_guardrails.md";
export const VOICE_FILE = "_voice.md";
/* The live version. Earlier versions stay in the folder, untouched: a
   change to a prompt is a new version, never an edit in place (PRD 12.8).
   v27 (PM 2026-12-09): the looking_for field echoes the question's four
   theme sentences verbatim, so a need she already stated comes back with
   its chip PRESELECTED.
   v28 (PM 2026-12-09, verbatim: "The food and drinks were already
   specified by user in "tell me about yourself". those whould be
   pre-selected in this screen"): the same preselect rule for the eating
   screen - every food AND drink the answer states is returned in
   food_veg, a stated idea that fits a chip as that chip exactly, and a
   stated drink also names its drink chip even when the style detail
   goes in food_drink.
   v29 (PM 2026-12-09, verbatim: "User had provided drink information
   in the "tell me about yourself". the value must be prepopulated"):
   the drink question's text box shows the review's food_drink string,
   so a stated drink fills food_drink in her own words (with the style
   when she stated one), even when a drink chip is also named in
   food_veg, and "None" when she drinks none of it.
   v30 (PM 2026-12-09, verbatim: "User had provided answer in "tell me
   about yourself". Answer must be prepopulated here"): the same
   PREPOPULATE rule on the whole free-text block - every one of those
   screens shows exactly the returned string in its box, so a topic the
   answer stated (weekdays and kin) is returned in her own words, and
   null only when the answer says nothing about that topic. */
export const CLARIFYER_PROMPT = "onboarding-clarifier.v64.md";
/* The profile-writing call's live version (PRD 12.8: a change is a new
   version file, never an edit in place).
   v3 (PM 2026-12-09, verbatim: "Every sentence in the profile must
   start in a new row"): the private summary's sentences are no longer
   run together into flowing paragraphs - every sentence starts on its
   own row, a blank line between themes. The public summary stays one
   flowing paragraph. v2 stays beside it, unedited (PRD 12.8). */
export const PROFILE_WRITER_PROMPT = "profile-writer.v7.md";
/* The Picks writer's live version - AI call 5 in HLD section 8, whose
   trigger is "Router says places; For-you refresh". v1 does the RANKING
   half (PM 2026-12-10: the curation list must depend on the area, the
   personality and the preferences, and read what the person liked
   before). Every fact beside a pick is still substituted by code from
   the Places payload; the model only decides the ORDER. */
export const PICKS_WRITER_PROMPT = "picks-writer.v5.md";
/* The Find Company gate: safe first, then does it need another person.
   Pointed at from one place like the rest, so a bump is one edit and a
   test can read the live file (it was hard-coded in companyVet.ts, and
   v1.md's own header already said v2). */
export const COMPANY_NEED_PROMPT = "company-need.v5.md";
export const LOCAL_NEED_PROMPT = "local-need.v2.md";
/* The curation-item "Ask the locals" box gate (PM 2026-12-26): safety +
   relevance to the selected place. v1 is its first version. */
export const PLACE_ASK_PROMPT = "place-ask.v2.md";
/* The helper-reply assessment call's live version. */
export const REPLY_ASSESSOR_PROMPT = "helper-reply-assessor.v2.md";
/* The voice interview's live version (PM design 2026-12-08: the spoken
   conversation on Tell Me About Yourself). Drives the TALKING only -
   the reading of each captured answer stays in the clarify call above,
   so neither prompt does the other's job. v2 (2026-12-08, from the live
   E2E run of v1): the history now carries every exchange - recap,
   consent, failed attempts - so the model never repeats a said line,
   counts retries honestly, and captures the exact option text. v1
   stays untouched beside it (PRD 12.8). */
export const VOICE_CONVERSER_PROMPT = "onboarding-voice-converser.v2.md";
/* The settle-in city-content call's live version (PM rule 2026-12-09,
   verbatim: "Remove seeded data - Bangalore. Always inform about the
   city the user has moved to. Fetch data about the city from latest
   credible sources only considering today's date"): the plan's text is
   fetched for the person's own city with today's date in the request.
   v1 is its first version. */
export const PLAN_CITY_PROMPT = "plan-city-content.v1.md";
/* The home-page chatbot's city-answer call's live version (PM 2026-12-16:
   a fact question must be answered from the latest credible information
   about the person's city as of today, with citations - the old loose
   title matcher answered an ice-cream question with the housing item).
   v1 is its first version. */
export const CHATBOT_ANSWER_PROMPT = "chatbot-city-answer.v10.md";

/** The PRD 12.3 part headers, in the order every prompt must carry them.
    Guardrails and Voice are composed from the shared blocks, so a prompt
    file marks them with placeholders instead of headers. */
export const PROMPT_PARTS = [
  "Role", "Goal", "Instructions", "Constraints", "Guardrails", "Voice",
  "Examples", "Output structure",
] as const;

/** Where the prompt files live, tried in order. The dev server runs from
    src/frontend; a build may run from the repo root. */
const ROOTS = ["lib/prompts", "src/frontend/lib/prompts"];

function readPrompt(name: string, roots: string[]): string {
  for (const root of roots) {
    try {
      return readFileSync(join(root, name), "utf8");
    } catch {
      /* try the next root */
    }
  }
  throw new Error(`prompt file not found: ${name}`);
}

/** Composes the system message for the onboarding clarifier: the versioned
    prompt file with the shared guardrail and voice blocks filled in. HTML
    comments (the file's own provenance notes) are stripped - they are for
    the repo, not for the model. Throws if any file is missing or a
    placeholder is left unfilled, so a partial prompt can never be sent. */
export function composeSystemPrompt(
  promptFile: string = CLARIFYER_PROMPT,
  roots: string[] = ROOTS
): string {
  const guardrails = readPrompt(GUARDRAILS_FILE, roots);
  const voice = readPrompt(VOICE_FILE, roots);
  const template = readPrompt(promptFile, roots);

  const composed = template
    .replace(`{{${GUARDRAILS_FILE}}}`, guardrails)
    .replace(`{{${VOICE_FILE}}}`, voice)
    /* HTML comments are the files' provenance notes for the repo, stripped
       from whatever is sent to the model - in the version file AND in the
       shared blocks. */
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  /* A prompt that did not ask for both shared blocks is not a valid Ally
     prompt; one that asked but did not get them must never be sent. */
  if (/\{\{[^}]+\}\}/.test(composed)) throw new Error("unfilled prompt placeholder");

  return composed;
}
