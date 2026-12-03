/* The reply-assessment call: is this helper's reply a meaningful answer?
   The PM's Lantern rule depends on the judgement: a meaningful reply
   earns one Lantern (configurable in rules.LANTERN_CONFIG).

   TWO SOURCES, ONE CONTRACT (the repo's standing pattern):
   - MISTRAL_API_KEY set: the question is not needed — the reply alone is
     judged by the model with the composed prompt (helper-reply-assessor.v1)
     and a strict JSON schema.
   - No key, a timeout, a refusal or an off-spec reply: the deterministic
     fallback judges instead — a real answer, at least forty characters of
     it, that was not blocked. Cruder than the model, but the same
     contract, so the demo works offline and the tests stay deterministic.

   Nothing here awards anything: it returns a judgement, and the store's
   applyReplyAssessment does the awarding, once per conversation. */

import { composeSystemPrompt, REPLY_ASSESSOR_PROMPT } from "./prompts/compose.ts";

const API_KEY = process.env.MISTRAL_API_KEY?.trim() || "";
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 8000;

export interface ReplyAssessment {
  meaningful: boolean;
  rationale: string;
  model: string | null;
}

/** The deterministic fallback: a reply of at least forty characters that
    was not blocked counts as a real answer. */
export function rulesReplyMeaningful(body: string): boolean {
  return body.trim().length >= 40;
}

let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt(REPLY_ASSESSOR_PROMPT);
  return composedPrompt;
}

function schema() {
  return {
    name: "reply_assessment",
    schema: {
      type: "object",
      properties: {
        meaningful: {
          type: "boolean",
          description:
            "True only when the reply is a real answer to the asker's need: advice, " +
            "a place, a name, a direction, a price, a next step, or a useful honest no.",
        },
        rationale: {
          type: "string",
          description: "One short line, at most fifteen words, plain English.",
        },
      },
      required: ["meaningful", "rationale"],
      additionalProperties: false,
    },
  };
}

/** Judge one reply. Never throws: the fallback answers instead. */
export async function assessReply(replyBody: string): Promise<ReplyAssessment> {
  if (!API_KEY) {
    return {
      meaningful: rulesReplyMeaningful(replyBody),
      rationale: "Judged by the rules: a real answer, at least forty characters.",
      model: null,
    };
  }
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 120,
        messages: [
          { role: "system", content: systemPrompt() },
          { role: "user", content: `The helper's reply:\n"""${replyBody.slice(0, 1000)}"""` },
        ],
        response_format: { type: "json_schema", json_schema: schema() },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    if (choice?.stop_reason === "refusal" || !choice?.message?.content) throw new Error("no content");
    const raw = JSON.parse(choice.message.content) as { meaningful?: unknown; rationale?: unknown };
    if (typeof raw.meaningful !== "boolean" || typeof raw.rationale !== "string") throw new Error("off spec");
    return {
      meaningful: raw.meaningful,
      rationale: raw.rationale.slice(0, 120),
      model: MODEL,
    };
  } catch {
    return {
      meaningful: rulesReplyMeaningful(replyBody),
      rationale: "Judged by the rules: a real answer, at least forty characters.",
      model: null,
    };
  }
}
