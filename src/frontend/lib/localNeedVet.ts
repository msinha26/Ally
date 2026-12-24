/* ---------------------------------------------------------------------------
   lib/localNeedVet.ts — AI assessment of whether an Ask-locals question
   needs a LOCAL or is publicly answerable.

   PM 2026-12-24: "AI must assess whether locals can provide any other
   information more valuable which is not publicly available." Weather,
   "who is the PM of India", fares — a web search answers those reliably,
   so they must NOT go to locals (the person is told to use the Home chat).
   Contacts, unlisted skills ("can somebody teach me trigonometry?"),
   local lived experience ("is this road safe at night?") — only a local
   can answer; those go through.

   Safety is decided first and never fails open: an inappropriate ask is
   refused as "inappropriate", never as "public" (saying "use the chat"
   to a harmful ask invites it again elsewhere).

   The PUBLIC/LOCAL judgement fails OPEN when the model cannot be asked
   (no key, timeout, bad JSON): the caller then falls back to the existing
   keyword router (store.routeRequest), which is the offline behaviour the
   app always had. A wrong allow is one odd notification; a wrong refuse
   tells a person their real need is not real.
   --------------------------------------------------------------------------- */

import { LOCAL_NEED_PROMPT, composeSystemPrompt } from "./prompts/compose.ts";

const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 8_000;

let PROMPT: string | null = null;
function prompt(): string {
  if (PROMPT === null) PROMPT = composeSystemPrompt(LOCAL_NEED_PROMPT);
  return PROMPT;
}

let fetcherForTests: typeof fetch | null = null;
export function setLocalNeedFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

export type LocalNeedVerdict =
  | { ok: true; read: true; reason: "local" }
  | { ok: true; read: false }
  | { ok: false; read: true; reason: "public" | "dating" | "inappropriate"; message: string };

export async function vetLocalNeedWithAI(text: string): Promise<LocalNeedVerdict> {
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
    const parsed = JSON.parse(raw) as { ok?: boolean; reason?: string; message?: string; category?: string };
    if (parsed.ok === true) return { ok: true, read: true, reason: "local" };
    if (parsed.reason === "inappropriate") {
      const allowed = ["violence", "sexual content", "danger", "crime",
                       "fraud", "profanity", "abuse"];
      const named = String(parsed.category ?? "").trim().toLowerCase();
      const category = allowed.includes(named) ? named : "this";
      return {
        ok: false, read: true, reason: "inappropriate",
        message: `I am sorry but questions pertains to ${category}. Pls ask another question.`,
      };
    }
    if (parsed.reason === "dating") {
      return {
        ok: false, read: true, reason: "dating",
        message: "Ally is not a dating platform - please use a dating app for that.",
      };
    }
    return {
      ok: false, read: true, reason: "public",
      message: String(parsed.message ?? "") ||
        "This one can be answered right away in the Home chat - try asking Ally there. Locals are for things that aren't published online.",
    };
  } catch {
    return { ok: true, read: false };
  }
}
