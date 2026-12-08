/* ---------------------------------------------------------------------------
   lib/tts.ts — Deepgram Aura-2 text-to-speech for Ally's voice.

   PM decision 2026-12-08, on the voice-onboarding design (canvas
   "voice-onboarding-design", section 6): "whichever is cheapest and
   accurate enough, and with less latency, we'll go with that." Aura-2
   won on the numbers: $30 per 1M characters against ElevenLabs Flash
   v2.5's $40, the same end-to-end latency band in independent
   benchmarks, and the same console and account as the Nova-3 STT key
   already in SPEECH_TO_TEXT — one vendor for the whole speech stack.
   Aura-1 ($15/1M) was considered and rejected as the weaker voice.

   The key is SERVER ONLY (TEXT_TO_SPEECH, never NEXT_PUBLIC_), read at
   CALL time so it can be set without restarting the process that loaded
   this module — the same pattern as deepgramKey() in lib/speech.ts. No
   Deepgram SDK: one fetch, no package installs.

   When the key is absent or Deepgram cannot answer, the caller gets
   null: the words still reach the person as TEXT on the screen (the
   transcript is the record, PM design 2026-12-08), and nothing is
   faked. There is no stand-in audio.
   --------------------------------------------------------------------------- */

/** The Deepgram key, read at call time. Absent means the voice honestly
 *  reports "not configured" on screen instead of pretending. */
export function deepgramTtsKey(): string | undefined {
  const k = process.env.TEXT_TO_SPEECH;
  return typeof k === "string" && k.trim() ? k.trim() : undefined;
}

/* One missing-key warning per process, the same pattern as
   lib/speech.ts: a key that is set and silently skipped looks exactly
   like a Deepgram outage otherwise. */
let warnedNoKey = false;

/** The model PM's decision pinned: Aura-2, the voice tier the design
 *  chose. Pinned in the query string, never "latest" alone. Thalia is
 *  a female English voice - the same persona the whole product writes
 *  in ("Ally, her companion in the city"). */
export const DEEPGRAM_TTS_MODEL = "aura-2-thalia-en";

export interface Spoken {
  audio: ArrayBuffer;
  contentType: string;
}

/** Injectable fetch, the same pattern as setSpeechFetcherForTests in
 *  lib/speech.ts, so the suite can pin the request without network. */
let fetcherForTests: typeof fetch | null = null;
export function setTtsFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

const TIMEOUT_MS = 15000;

/** The most Ally ever says in one turn: the converser prompt keeps it to
 *  two short sentences, and a ceiling keeps a runaway reply from being
 *  paid for twice (characters AND seconds). */
export const MAX_TTS_CHARS = 500;

/** Sends text to Deepgram Aura-2 and returns the spoken audio, or null
 *  when it cannot answer (no key, a timeout, a bad status, an empty
 *  body). There is NO stand-in audio: the person still gets the words as
 *  text on the screen, which is the record anyway. */
export async function speakText(text: string): Promise<Spoken | null> {
  const key = deepgramTtsKey();
  const clean = text.trim().slice(0, MAX_TTS_CHARS);
  if (!key) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      console.warn(
        "[tts] Deepgram skipped: TEXT_TO_SPEECH is not set - Ally's words will show as text on the screen, and no audio is invented",
      );
    }
    return null;
  }
  if (!clean) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const doFetch = fetcherForTests ?? fetch;
  try {
    const res = await doFetch(
      `https://api.deepgram.com/v1/speak?model=${DEEPGRAM_TTS_MODEL}&encoding=mp3`,
      {
        method: "POST",
        headers: {
          Authorization: `Token ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: clean }),
        signal: controller.signal,
      },
    );
    if (!res.ok) throw new Error(`deepgram ${res.status}`);
    const contentType = res.headers.get("content-type") ?? "audio/mpeg";
    const audio = await res.arrayBuffer();
    if (!audio || audio.byteLength === 0) throw new Error("empty body");
    return { audio, contentType };
  } catch (e) {
    console.warn(
      `[tts] Deepgram failed - ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}; the words stay on screen as text, and no audio is invented`,
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}
