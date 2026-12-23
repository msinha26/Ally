/* ---------------------------------------------------------------------------
   lib/companyVet.ts — AI assessment of whether a Find Company question
   genuinely needs another person.

   PM 2026-12-17: "DON'T RELY ON KEYWORDS ONLY. USE AI INTELLIGENCE to
   assess whether a question requires company or not."

   Two layers, in order:
     1. rules.vetCompanyQuestion - fixed rules, offline, instant. A keyword
        refusal stands on its own (safety-style categories never fail open).
     2. THIS model layer (company-need.v1 prompt, Mistral) judges the cases
        keywords cannot: "looking to connect with someone who has been to
        the reiki center" is valid without the word "company"; "what netflix
        series to watch" is not.

   RELEVANCE FAILS OPEN (same rule as /api/vet): no key, timeout, bad JSON
   -> allow. A wrong allow is one odd draft; a wrong refuse tells a person
   their real need is not real. The keyword layer still catches the clear
   not-company cases without any network.
   --------------------------------------------------------------------------- */

import { COMPANY_NEED_PROMPT, composeSystemPrompt } from "./prompts/compose.ts";

const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 8_000;
/* Composed through composeSystemPrompt so the shared guardrails
   (_guardrails.md, incl. the polite refusal for violence/sexual/crime/
   profanity) and the voice block are injected, like every other prompt.
   LAZY, not at module load: this module is imported by lib/actions.ts and
   so by every page - composing at import time meant a missing prompt file
   (e.g. a serverless bundle whose cwd has no lib/prompts) threw during
   module evaluation and 500'd EVERY page, not just the vet route. */
let PROMPT: string | null = null;
function prompt(): string {
  if (PROMPT === null) PROMPT = composeSystemPrompt(COMPANY_NEED_PROMPT);
  return PROMPT;
}

let fetcherForTests: typeof fetch | null = null;
export function setCompanyVetFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

export type CompanyVetVerdict =
  /** The model read it and says yes. `kind` is WHICH of the two valid
   *  shapes it recognised - somebody to talk a thing through with, or
   *  somebody to go out and do a thing with (PM 2026-12-21). */
  | { ok: true; read: true; kind?: "talk" | "outing" }
  /** The model could not be asked: no key, a timeout, bad JSON. The
   *  caller falls back to the keyword rule rather than guessing - which
   *  is the ONLY thing that layer now decides on its own. */
  | { ok: true; read: false }
  | {
      ok: false;
      /* PM 2026-12-20: "inappropriate" is its OWN verdict. It used to be
         folded into "not-company", so a violent or criminal ask was told
         its question "doesn't require company - Ally can answer it in the
         Home chat", which invites it to be asked again somewhere else. */
      read: true;
      reason: "not-company" | "dating" | "inappropriate";
      message: string;
    };

/** AI layer only - the keyword layer (rules.vetCompanyQuestion) runs before
 *  this in the action. Fail-open on any error or missing key. */
export async function vetCompanyWithAI(text: string): Promise<CompanyVetVerdict> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim() || "";
  if (!apiKey || !text.trim()) return { ok: true, read: false };
  try {
    const doFetch = fetcherForTests ?? fetch;
    const res = await doFetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 120,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: prompt() },
          { role: "user", content: text.slice(0, 400) },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return { ok: true, read: false };
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = (data.choices?.[0]?.message?.content ?? "").trim();
    const parsed = JSON.parse(raw) as {
      ok?: boolean; reason?: string; message?: string; category?: string;
      kind?: string;
    };
    if (parsed.ok === false) {
      if (parsed.reason === "inappropriate") {
        /* The shared guardrails' refusal shape, with the category named.
           Built HERE rather than trusted from the reply: the wording is
           Ally's, and it must never carry the question back or point at
           the Home chat - there is nowhere else to ask this. */
        const allowed = ["violence", "sexual content", "danger", "crime",
                         "fraud", "profanity", "abuse"];
        const named = String(parsed.category ?? "").trim().toLowerCase();
        const category = allowed.includes(named) ? named : "this";
        return {
          ok: false, read: true, reason: "inappropriate",
          message: `I am sorry but questions pertains to ${category}. Pls ask another question.`,
        };
      }
      const reason = parsed.reason === "dating" ? "dating" : "not-company";
      return {
        ok: false, read: true, reason,
        message: String(parsed.message ?? "") ||
          "This question doesn't require company - Ally can answer it in the Home chat. Please revise your question.",
      };
    }
    const kind = parsed.kind === "talk" || parsed.kind === "outing" ? parsed.kind : undefined;
    return { ok: true, read: true, kind };
  } catch {
    return { ok: true, read: false };
  }
}
