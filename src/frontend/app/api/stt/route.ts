/* ---------------------------------------------------------------------------
   POST /api/stt — the server proxy for onboarding voice answers.

   PM instruction 2026-12-08, verbatim: "SPEECH_TO_TEXT is added in
   .env.local to allow user to speak out his details during onboarding
   rather than type answers in 'tell me about yourself'. It will capture
   his speech to text and save in DB after analysis. Deepgram Nova-3 is
   used for this."

   The browser records and sends the audio blob here; this route holds
   the key and calls Deepgram, because the key must never reach the
   browser (the same rule as MISTRAL_API_KEY in /api/clarify). The
   transcript goes back to the answer box, where the person can edit it
   before it is saved — voice never bypasses the review.
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import { transcribeAudio } from "@/lib/speech";

/* A generous ceiling for a spoken onboarding answer (several minutes
   of webm/opus is well under this). Larger uploads are refused rather
   than paid for. */
const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(request: Request) {
  /* Signed in first: this route spends money on every call (the same
     rule as /api/clarify, PM 2026-12-08 session-guard sweep). */
  await requireUser();

  const contentType = request.headers.get("content-type") ?? "audio/webm";
  let audio: ArrayBuffer;
  try {
    audio = await request.arrayBuffer();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  if (!audio || audio.byteLength === 0) {
    return Response.json({ error: "no audio" }, { status: 400 });
  }
  if (audio.byteLength > MAX_BYTES) {
    return Response.json({ error: "recording too long" }, { status: 413 });
  }

  const transcript = await transcribeAudio(audio, contentType);
  if (!transcript) {
    /* Honest failure: no key configured, or Deepgram could not answer.
       NEVER a fake transcript — the person is told to type instead. */
    return Response.json(
      { error: "transcription unavailable" },
      { status: 503 },
    );
  }
  return Response.json({ text: transcript.text });
}
