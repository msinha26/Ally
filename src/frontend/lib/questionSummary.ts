/* ---------------------------------------------------------------------------
   lib/questionSummary.ts - Ally's one-line summary of a question put to locals.

   PM: "AI will summarize the question that the user has specified, what he
   is looking for, and AI will send email to all these users, locals, and so
   that they can reply to it."

   The summary is what the locals' email leads with: a newcomer's raw question
   ("hey anyone up for grocery shopping this weekend??") becomes one plain
   sentence ("A newcomer is looking for someone to go grocery shopping with
   this weekend."). Mistral chat completion, same key pattern as
   picksWriter (MISTRAL_API_KEY, read at call time, no SDK). With no key or
   on any failure the fallback is the question's own first sentence, capped -
   never a blank and never a thrown error into the ask flow.
   --------------------------------------------------------------------------- */

const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 10_000;

let fetcherForTests: typeof fetch | null = null;
export function setSummaryFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

/** One sentence, plain words, no emoji, max ~140 chars. When context is
 *  given (the city and the person's personality from onboarding), the summary
 *  says what they are looking for IN THAT CONTEXT. */
export async function summarizeQuestion(question: string, context?: { city: string; personality?: string | null }): Promise<string> {
  const text = question.trim().replace(/\s+/g, " ");
  if (!text) return "";
  const apiKey = process.env.MISTRAL_API_KEY?.trim() || "";
  if (!apiKey) return fallbackSummary(text);
  const ctx = context
    ? `\nCONTEXT (background only - never summarize this): settling in ${context.city}` +
      (context.personality ? `; personality ${context.personality}` : "") + "."
    : "";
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
        max_tokens: 80,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "The user message has two parts: MESSAGE (the newcomer's own typed or spoken " +
              "words) and CONTEXT (background). Summarize ONLY the MESSAGE: restate what THEY " +
              "are asking for in ONE short plain sentence (max 25 words), in your plain words - " +
              "e.g. MESSAGE \"hey anyone up for grocery shopping this weekend??\" becomes " +
              "\"someone to go grocery shopping with this weekend\". Never a generic description " +
              "of the person, never a persona summary, never advice, no emoji, no quotes. " +
              "Never summarize the CONTEXT or let it replace the MESSAGE. If the MESSAGE is a " +
              "question, restate the question itself. If the MESSAGE is junk or too short to " +
              "carry a meaning (test input like \"ABC ABC\"), the summary must be exactly: " +
              "\"User input insufficient for summary generation.\"",
          },
          { role: "user", content: `MESSAGE: "${text}"${ctx}` },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const out = (data.choices?.[0]?.message?.content ?? "").trim().replace(/\s+/g, " ");
    /* A rambling reply is capped, never shown whole (PM 2026-12-16: the
       summary must be the user's ask, short and plain). */
    const capped = out.length > 160 ? `${out.slice(0, 157)}…` : out;
    return capped || fallbackSummary(text);
  } catch {
    return fallbackSummary(text);
  }
}

/** PM 2026-12-16: when the input is junk and no meaningful summary can be
 *  drawn, the summary says exactly this - never a persona line, never blank. */
export const INSUFFICIENT_INPUT_SUMMARY = "User input insufficient for summary generation.";

function fallbackSummary(text: string): string {
  /* No key, and the input itself carries no meaning (junk / test input):
     the same fixed sentence, so the agree step never shows a persona line. */
  const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w));
  /* Junk / test input ("ABC ABC", "..."): too few words, or all very short
     (test-like), carries no meaning to summarize. */
  if (words.length < 2 || (words.length <= 3 && words.every((w) => w.length <= 3))) {
    return INSUFFICIENT_INPUT_SUMMARY;
  }
  const first = text.split(/(?<=[.!?])\s/)[0] ?? text;
  return first.length > 140 ? `${first.slice(0, 137)}…` : first;
}
