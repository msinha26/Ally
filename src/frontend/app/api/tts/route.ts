/* ---------------------------------------------------------------------------
   POST /api/tts — the server proxy for Ally's spoken voice (Deepgram
   Aura-2).

   PM decision 2026-12-08 (voice-onboarding design, section 6): Deepgram
   Aura-2 for TTS — "whichever is cheapest and accurate enough, and with
   less latency, we'll go with that" — one vendor with the existing
   Nova-3 STT key, no second account.

   The browser sends the exact line the converser wrote; this route
   holds the key and calls Deepgram, because the key must never reach
   the browser (the same rule as SPEECH_TO_TEXT in /api/stt and
   MISTRAL_API_KEY in /api/clarify). The audio comes back as a stream
   the client plays; the SAME line is always on screen as text, so a
   person in a noisy place, or with TTS unavailable, loses nothing: the
   transcript is the record (PM design 2026-12-08).
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import { MAX_TTS_CHARS, speakText } from "@/lib/tts";

export async function POST(request: Request) {
  /* Signed in first: this route spends money on every call (the same
     rule as /api/stt and /api/clarify, PM 2026-12-08 session-guard
     sweep). */
  await requireUser();

  let body: { text?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const text = (body.text ?? "").trim();
  if (!text) {
    return Response.json({ error: "no text" }, { status: 400 });
  }

  const spoken = await speakText(text.slice(0, MAX_TTS_CHARS));
  if (!spoken) {
    /* Honest failure: no key configured, or Deepgram could not answer.
       NEVER fake audio - the line is already on the person's screen as
       text, which is the record. */
    return Response.json(
      { error: "voice unavailable" },
      { status: 503 },
    );
  }
  return new Response(spoken.audio, {
    status: 200,
    headers: {
      "Content-Type": spoken.contentType,
      /* Spoken audio is per-person and per-turn; no cache holds it. */
      "Cache-Control": "no-store",
    },
  });
}
