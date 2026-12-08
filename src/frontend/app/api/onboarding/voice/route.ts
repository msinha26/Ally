/* ---------------------------------------------------------------------------
   POST /api/onboarding/voice — one turn of the spoken interview on the
   Tell Me About Yourself screen.

   PM design 2026-12-08 (canvas "voice-onboarding-design"): the voice
   conversation happens ON this screen. The converser prompt
   (onboarding-voice-converser.v1) drives the TALKING; the READING of
   every captured answer stays in the existing /api/clarify call (PM
   rule 2026-12-04: no deterministic layer during onboarding) — one
   prompt doing both gets worse at both, so this route never reads her
   words, never extracts a field, never names a skip. It sends the
   conversation state, the tree of questions that remain (lib/
   voiceRound.ts), and hands the model's reply to sanitizeTurn, which is
   storage hygiene only.

   WHAT IS SENT: her name, city and move details (for the recap), the
   verbatim history so far, the transcript of her last turn, and the
   remaining questions with keys, prompts and options — nothing else.
   The NAME is identity, not preference: it goes ONLY into the recap
   greeting, exactly as the typed flow already keeps it out of every
   model call's extraction context.

   When the call cannot answer — no key, a timeout, a refusal, an
   off-spec reply — the route returns 503 and the client stops the voice
   round honestly: every unanswered question stays on the screen as the
   typed question it already was. No deterministic stand-in speaks.
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import { composeSystemPrompt, VOICE_CONVERSER_PROMPT } from "@/lib/prompts/compose";
import {
  sanitizeTurn, stoppedTurn, voiceRemainingQuestions, type VoiceTurn,
} from "@/lib/voiceRound";
import type { Answers } from "@/lib/onboarding";

/** Server-only env, the same rule as MISTRAL_API_KEY in /api/clarify:
    the browser never sees the key. */
const API_KEY = process.env.MISTRAL_API_KEY?.trim() || "";
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";

const TIMEOUT_MS = 8000;

/* The strict schema the converser must answer in (the prompt file's own
   Output structure, machine-checked). question_key is a string the
   sanitizer validates against the remaining list, because the enum of
   keys changes every turn. */
function turnSchema() {
  return {
    name: "onboarding_voice_turn",
    schema: {
      type: "object",
      properties: {
        said_aloud: {
          type: "string",
          description:
            "The one or two sentences to speak aloud this turn. Empty only when next is stop.",
        },
        question_key: {
          type: ["string", "null"],
          description:
            "The key of the question you are asking, from the remaining list. Null when only acknowledging, recapping or closing.",
        },
        captured: {
          type: ["string", "null"],
          description:
            "The person's verbatim answer to the last question asked (the exact option text for an options question, digits for money). Null when nothing was captured.",
        },
        unclear: {
          type: "boolean",
          description:
            "True when the answer could not be captured and the question must appear on screen as a typed question.",
        },
        declined: {
          type: "boolean",
          description:
            "True when the person declined the interview itself. Say thanks and stop.",
        },
        next: {
          type: "string",
          enum: ["ask", "retry", "move_on", "close", "stop"],
          description:
            "ask: asking a new question. retry: re-asking the same one. move_on: after an unclear or refused question. close: the tree is done, say goodbye. stop: ended or declined.",
        },
      },
      required: ["said_aloud", "question_key", "captured", "unclear", "declined", "next"],
      additionalProperties: false,
    },
  };
}

let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt(VOICE_CONVERSER_PROMPT);
  return composedPrompt;
}

/** What the model is told, one user message per turn. */
function userMessage(
  answers: Answers,
  transcript: string,
  askedKey: string | null,
  history: { key: string; question: string; answer: string }[],
  remaining: { key: string; prompt: string; options?: string[] }[],
): string {
  const name = answers.name ?? "";
  const city = answers.city ?? "";
  const movedFrom = answers.moved_from ?? "";
  const isNew = answers.is_new ?? "";
  const arrived = answers.arrived_on ?? "";
  const lines: string[] = [];
  lines.push("THE PERSON (for the recap and the greeting only, never asked again):");
  lines.push(`name: ${name}`);
  lines.push(`city they are setting up in: ${city}`);
  lines.push(`moved from: ${movedFrom}`);
  lines.push(`new to the city: ${isNew}`);
  lines.push(`arrived: ${arrived}`);
  lines.push("");
  if (history.length > 0) {
    lines.push("THE INTERVIEW SO FAR (question, then her verbatim answer):");
    for (const h of history.slice(-12)) {
      lines.push(`${h.key} — asked: ${h.question}`);
      lines.push(`${h.key} — answer: ${h.answer}`);
    }
    lines.push("");
  }
  if (transcript) {
    lines.push(`HER LAST SPOKEN WORDS (they answer the question "${askedKey ?? "(the recap)"}"):`);
    lines.push(`"""${transcript.slice(0, 2000)}"""`);
    lines.push("");
  } else {
    lines.push("This is the FIRST turn: say the recap, wait for her yes-or-correction. Do not ask any other question yet.");
    lines.push("");
  }
  lines.push("THE QUESTIONS YOU MAY STILL ASK, in tree order (key, then the question, then the options if it has any):");
  for (const q of remaining) {
    lines.push(`${q.key} — ${q.prompt}${q.options?.length ? ` — options: ${q.options.join(" | ")}` : ""}`);
  }
  lines.push("");
  lines.push("Answer with the one JSON object the output structure defines.");
  return lines.join("\n");
}

export async function POST(request: Request) {
  /* Signed in first: this route spends money on every call (the same
     rule as /api/clarify, PM 2026-12-08 session-guard sweep). */
  await requireUser();

  let body: {
    answers?: Answers;
    transcript?: string;
    askedKey?: string | null;
    history?: { key: string; question: string; answer: string }[];
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  const answers: Answers = body.answers ?? {};
  const transcript = (body.transcript ?? "").trim();
  const askedKey = typeof body.askedKey === "string" && body.askedKey ? body.askedKey : null;
  const history = Array.isArray(body.history) ? body.history : [];

  /* No key: the voice round honestly cannot run. The client keeps the
     typed flow; nothing is spoken, captured or skipped on her behalf. */
  if (!API_KEY) return Response.json({ error: "voice unavailable" }, { status: 503 });

  const remaining = voiceRemainingQuestions(answers);
  /* The tree is done: the model is only ever asked to close. */
  const treeDone = remaining.length === 0 && transcript === "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
        max_tokens: 400,
        messages: [
          { role: "system", content: systemPrompt() },
          {
            role: "user",
            content: treeDone
              ? "The interview is done. Say the closing line (anything else they would want you to know, thanks by name, you will take a minute to put it together) and close."
              : userMessage(answers, transcript, askedKey, history, remaining),
          },
        ],
        response_format: { type: "json_schema", json_schema: turnSchema() },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    if (choice?.stop_reason === "refusal" || !choice?.message?.content) throw new Error("no content");
    const raw = JSON.parse(choice.message.content) as Record<string, unknown>;
    const turn = sanitizeTurn(raw, remaining.map((q) => q.key));
    if (!turn) throw new Error("off-spec turn");
    const reply: VoiceTurn = treeDone ? { ...turn, next: "close" } : turn;
    return Response.json(reply);
  } catch (e) {
    console.warn(`voice: Mistral failed for the interview turn - ${
      e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    }; the voice round stops honestly and every unanswered question stays on the screen as a typed question (PM rule 2026-12-04: no deterministic stand-in speaks)`);
    return Response.json({ error: "voice unavailable", turn: stoppedTurn() }, { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}
