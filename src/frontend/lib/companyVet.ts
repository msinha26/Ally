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

import { readFileSync } from "node:fs";
import { join } from "node:path";

const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 8_000;
/* The Next.js server bundle leaves import.meta.dirname undefined, which
   500'd every page - read the prompt cwd-relative like compose.ts does. */
const PROMPT = (() => {
  for (const root of ["lib/prompts", "src/frontend/lib/prompts"]) {
    try {
      return readFileSync(join(root, "company-need.v1.md"), "utf8");
    } catch {
      /* try the next root */
    }
  }
  return "";
})();

let fetcherForTests: typeof fetch | null = null;
export function setCompanyVetFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

export type CompanyVetVerdict =
  | { ok: true }
  | { ok: false; reason: "not-company" | "dating"; message: string };

/** AI layer only - the keyword layer (rules.vetCompanyQuestion) runs before
 *  this in the action. Fail-open on any error or missing key. */
export async function vetCompanyWithAI(text: string): Promise<CompanyVetVerdict> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim() || "";
  if (!apiKey || !text.trim()) return { ok: true };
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
          { role: "system", content: PROMPT },
          { role: "user", content: text.slice(0, 400) },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return { ok: true };
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = (data.choices?.[0]?.message?.content ?? "").trim();
    const parsed = JSON.parse(raw) as { ok?: boolean; reason?: string; message?: string };
    if (parsed.ok === false) {
      const reason = parsed.reason === "dating" ? "dating" : "not-company";
      return {
        ok: false, reason,
        message: String(parsed.message ?? "") ||
          "This question doesn't require company - Ally can answer it in the Home chat. Please revise your question.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
