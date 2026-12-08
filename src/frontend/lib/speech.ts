/* ---------------------------------------------------------------------------
   lib/speech.ts — Deepgram Nova-3 speech-to-text for onboarding answers.

   PM instruction 2026-12-08, verbatim: "SPEECH_TO_TEXT is added in
   .env.local to allow user to speak out his details during onboarding
   rather than type answers in 'tell me about yourself'. It will capture
   his speech to text and save in DB after analysis. Deepgram Nova-3 is
   used for this."

   Voice is an INPUT METHOD, not a new answer pipeline: the transcript
   lands in the same answer box the person can edit before saving, and
   the existing /api/clarify review + Supabase storage read it exactly
   like a typed answer. English only for now (PM: "consider English
   language only for now").

   The key is SERVER ONLY (SPEECH_TO_TEXT, never NEXT_PUBLIC_), read at
   CALL time so it can be set without restarting the process that
   loaded this module — the same pattern as googleApiKey() in
   lib/areas.ts. No Deepgram SDK: one fetch, no package installs.
   --------------------------------------------------------------------------- */

/** The Deepgram key, read at call time. Absent means the mic honestly
 *  reports "not configured" instead of pretending. */
export function deepgramKey(): string | undefined {
  const k = process.env.SPEECH_TO_TEXT;
  return typeof k === "string" && k.trim() ? k.trim() : undefined;
}

/* One missing-key warning per process, so the dev log says it once —
   the same pattern as the areas Google fallback. A key that is set and
   silently skipped looks exactly like a Deepgram outage otherwise. */
let warnedNoKey = false;

/** The model PM named: Nova-3. Pinned in the query string, never
 *  "latest" alone. */
export const DEEPGRAM_MODEL = "nova-3";

export interface Transcript {
  text: string;
}

/** Injectable fetch, the same pattern as setAreaFetcherForTests in
 *  lib/areas.ts, so the suite can pin the request without network. */
let fetcherForTests: typeof fetch | null = null;
export function setSpeechFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

const TIMEOUT_MS = 15000;

/** Sends raw recorded audio to Deepgram and returns the transcript, or
 *  null when it cannot answer (no key, a timeout, a bad status, an
 *  empty reply). There is NO stand-in transcript: a fake one would be
 *  stored as the person's own words (PM rule 2026-12-04: no
 *  deterministic layer during onboarding — nothing invents an answer). */
export async function transcribeAudio(
  audio: ArrayBuffer,
  contentType: string,
): Promise<Transcript | null> {
  const key = deepgramKey();
  if (!key) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      console.warn(
        "[stt] Deepgram skipped: SPEECH_TO_TEXT is not set - the mic will say it is not configured, and no transcript is invented",
      );
    }
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const doFetch = fetcherForTests ?? fetch;
  try {
    const res = await doFetch(
      `https://api.deepgram.com/v1/listen?model=${DEEPGRAM_MODEL}&language=en&punctuate=true&smart_format=true`,
      {
        method: "POST",
        headers: {
          Authorization: `Token ${key}`,
          "Content-Type": contentType || "audio/webm",
        },
        body: audio,
        signal: controller.signal,
      },
    );
    if (!res.ok) throw new Error(`deepgram ${res.status}`);
    const data = (await res.json()) as {
      results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    };
    const text =
      data?.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "";
    return text ? { text } : null;
  } catch (e) {
    console.warn(
      `[stt] Deepgram failed - ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}; no transcript was returned and nothing was invented`,
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}
