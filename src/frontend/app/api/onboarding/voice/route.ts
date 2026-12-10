/* ---------------------------------------------------------------------------
   POST /api/onboarding/voice — one turn of the spoken interview on the
   Tell Me About Yourself screen.

   PM design 2026-12-08 (canvas "voice-onboarding-design"): the voice
   conversation happens ON this screen. The converser prompt
   (onboarding-voice-converser.v2) drives the TALKING; the READING of
   every captured answer stays in the existing /api/clarify call (PM
   rule 2026-12-04: no deterministic layer during onboarding) — one
   prompt doing both gets worse at both, so this route never reads her
   words, never extracts a field, never names a skip. It sends the
   conversation state, the tree of questions that remain (lib/
   voiceRound.ts), and hands the model's reply to sanitizeTurn, which is
   storage hygiene only.

   THE HISTORY CARRIES EVERY EXCHANGE (v2, from the live E2E run of v1,
   2026-12-08): the recap, the consent, the captured answers AND the
   failed attempts. A history of captures alone made the model re-ask
   the recap on every turn and lose count of its one retry per
   question; the client sends each exchange as it completes, with the
   question exactly as Ally asked it.

   WHAT IS SENT: her name, city and move details (for the recap), the
   whole conversation so far, the transcript of her last turn and the
   question it answered, and the remaining questions with keys,
   prompts and options — nothing else. The NAME is identity, not
   preference: it goes ONLY into the recap greeting, exactly as the
   typed flow already keeps it out of every model call's extraction
   context.

   When the call cannot answer — no key, a timeout, a refusal, an
   off-spec reply — the route returns 503 and the client stops the voice
   round honestly: every unanswered question stays on the screen as the
   typed question it already was. No deterministic stand-in speaks.
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import { composeSystemPrompt, VOICE_CONVERSER_PROMPT } from "@/lib/prompts/compose";
import {
  allowedVoiceKeys, inferAskedKey, sanitizeTurn, stoppedTurn, voiceBurntKeys, voiceRemainingQuestions,
  type VoiceHistoryEntry, type VoiceTurn,
} from "@/lib/voiceRound";
import type { Answers } from "@/lib/onboarding";

/** Server-only env, the same rule as MISTRAL_API_KEY in /api/clarify:
    the browser never sees the key. */
const API_KEY = process.env.MISTRAL_API_KEY?.trim() || "";
/* The converser runs on its OWN model, not /api/clarify's: the live
   2026-12-08 E2E run showed mistral-small-latest cannot reliably map
   spoken words to the exact option ("she her" stayed null, "I am
   thirty two" came back verbatim instead of the band "25 to 34"), so
   every options question would land on the typed screen. Medium maps
   every case correctly; VOICE_MODEL overrides it if the PM sets one. */
const MODEL = process.env.VOICE_MODEL?.trim() || "mistral-medium-latest";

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
            "The key of the NEXT question your said_aloud asks, from the remaining list - never the question named in THIS TURN, never one already asked or answered. Null when only acknowledging or closing.",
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
            "ask: asking a new question. retry: re-asking the same one (only when no failed attempt is in the history). move_on: after an unclear or refused question. close: the tree is done, say goodbye. stop: ended or declined.",
        },
      },
      required: ["said_aloud", "question_key", "captured", "captured_key", "unclear", "declined", "next"],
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
  askedPrompt: string,
  history: VoiceHistoryEntry[],
  remaining: { key: string; prompt: string; options?: string[]; multi?: boolean }[],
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
    /* EVERY exchange goes in, captures AND failures (v2, from the live
       E2E run of v1: a history of captures alone made the model re-ask
       the recap every turn and lose count of retries). */
    lines.push("THE INTERVIEW SO FAR (every exchange, in order; \"unclear\" marks a FAILED attempt at that question; a \"recap\" or \"consent\" entry means that line was SAID and must never be said again):");
    for (const h of history.slice(-12)) {
      lines.push(`${h.key} — asked: ${h.question || "(the recap or the consent)"}`);
      lines.push(`${h.key} — answer: ${h.answer || "(nothing came through)"}${h.unclear ? " — unclear: TRUE, this attempt FAILED" : ""}`);
    }
    lines.push("");
  }
  if (transcript) {
    /* THIS TURN names the question her words answer, because the live
       2026-12-08 E2E run showed the model otherwise reading "captured"
       as the answer to question_key (the question it is asking NEXT)
       and returning null on every answered question. */
    lines.push(`THIS TURN: her words answer ${askedKey ? `the question "${askedKey}"` : "what you just said"}: "${askedPrompt.slice(0, 300)}"`);
    lines.push("HER LAST SPOKEN WORDS:");
    lines.push(`"""${transcript.slice(0, 2000)}"""`);
    const askedQ0 = remaining.find((q) => q.key === askedKey);
    lines.push(askedQ0?.options?.length
      ? `Set captured to her answer to ${askedKey}: it has options, so captured MUST be copied EXACTLY from these options: ${askedQ0.options.join(" | ")}. Translate her words to the option they mean (a spoken age becomes its band, a spoken pronoun becomes Woman or Man). If her words do not clearly mean one option, captured is null and unclear is true.`
      : `Set captured to her answer to ${askedKey}: it has no options, so captured is her VERBATIM words, or null when her words do not answer it.`);
    if (!askedKey && transcript) lines.push("She is answering what you just said. If her words answer one of the listed questions, name that key in captured_key.");
    lines.push("");
  } else if (history.length === 0) {
    lines.push("This is the FIRST turn: say the recap, wait for her yes-or-correction. Do not ask any other question yet.");
    lines.push("");
  } else {
    lines.push("She said NOTHING THIS TURN (the transcription failed or came back empty). The exchange is a FAILED attempt at that question: do not retry it again if the history already shows one failure on it.");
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
    askedPrompt?: string;
    history?: VoiceHistoryEntry[];
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  const answers: Answers = body.answers ?? {};
  const transcript = (body.transcript ?? "").trim();
  const askedKey = typeof body.askedKey === "string" && body.askedKey ? body.askedKey : null;
  const askedPrompt = typeof body.askedPrompt === "string" ? body.askedPrompt.slice(0, 400) : "";
  const history: VoiceHistoryEntry[] = Array.isArray(body.history)
    ? body.history.slice(-12)
    : [];

  /* No key: the voice round honestly cannot run. The client keeps the
     typed flow; nothing is spoken, captured or skipped on her behalf. */
  if (!API_KEY) return Response.json({ error: "voice unavailable" }, { status: 503 });

  /* A question whose retry is spent (two failed attempts in the
     history) is not askable at all: it is not even shown to the model,
     and it stays on the screen as the typed question it always was
     (found live in the 2026-12-08 E2E run: the prompt rule alone did
     not stop the model re-asking a twice-failed question). */
  const burnt = voiceBurntKeys(history);
  const remaining = voiceRemainingQuestions(answers).filter((q) => !burnt.has(q.key));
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
              : userMessage(answers, transcript, askedKey, askedPrompt, history, remaining),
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
    /* The keys allowed this turn: the remaining tree questions PLUS the
       recap/consent phase keys not yet spoken (found live in the
       2026-12-08 E2E run: without keys on those turns the model re-asked
       the consent after her yes, because the consent existed nowhere in
       the history it saw). */
    let turn = sanitizeTurn(raw, allowedVoiceKeys(remaining.map((q) => q.key), history, askedKey), askedKey);
    if (!turn) throw new Error("off-spec turn");
    /* Hygiene on the MODEL'S OWN OUTPUT, never a reading of her words
       (the same class of check as the key list itself), from the live
       2026-12-08 E2E run:
       1. An options question may only be captured as one of the EXACT
          options the model was given - a near-variant ("I moved for my
          job" for the option "I moved for a job") would be stored as a
          value the catalogue never defined, silently breaking every
          branch that reads it. A non-exact capture is dropped: the
          exchange is unclear, the question stays a typed question.
       2. The model sometimes re-asks the key it captured in this same
          turn - a question just answered can never be re-asked, so the
          key is dropped and Ally only acknowledges; the next turn picks
          the branch.
       3. The model sometimes closes while questions are still owed -
          a close with questions remaining is a lie, so it becomes a
          move_on and the interview continues. */
    /* The repair for null-keyed asks: when her words were captured but
       the model named no key (it mirrors the null key it was given),
       infer the key from ALLY'S OWN spoken prompt - the question she
       was asked - never from her words. */
    if (turn.captured && !turn.captured_key) {
      const inferred = inferAskedKey(askedPrompt, remaining);
      if (inferred) turn = { ...turn, captured_key: inferred };
    }
    /* capKey is held in a const because `turn` is a let: TypeScript drops its
       non-null narrowing inside the find() closure, and reading the key once
       is also what the check below means. */
    const capKey = turn.captured_key;
    const capQ = capKey ? remaining.find((q) => q.key === capKey) : undefined;
    if (turn.captured && capQ?.options?.length && !capQ.multi
        && !capQ.options.includes(turn.captured)) {
      turn = { ...turn, captured: null, captured_key: null, unclear: true };
    }
    if (turn.captured && askedKey && turn.question_key === askedKey) {
      turn = { ...turn, question_key: null };
    }
    if (turn.next === "close" && remaining.some((q) => q.key !== askedKey)) {
      turn = { ...turn, next: "move_on", question_key: null };
    }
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
