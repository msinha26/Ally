import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* PM instruction 2026-12-08, verbatim: "SPEECH_TO_TEXT is added in
   .env.local to allow user to speak out his details during onboarding
   rather than type answers in 'tell me about yourself'. It will
   capture his speech to text and save in DB after analysis. Deepgram
   Nova-3 is used for this."

   These pins hold the real mic to its promises: the key stays on the
   server, the model is Nova-3 as PM named it, the transcript is what
   Deepgram returned (never an invention), and the missing-key case
   degrades honestly to typing. */

const FRONTEND = resolve(import.meta.dirname, "..", "..", "src", "frontend");

test("the key is read from SPEECH_TO_TEXT at call time - never NEXT_PUBLIC_", async () => {
  const { transcribeAudio, deepgramKey } = await import(FRONTEND + "/lib/speech.ts");
  const seen: string[] = [];
  try {
    process.env.SPEECH_TO_TEXT = "  test-key  ";
    assert.equal(deepgramKey(), "test-key", "the key must be trimmed at call time");
    await transcribeAudio(new Uint8Array([1, 2]).buffer, "audio/webm");
    const route = readFileSync(resolve(FRONTEND, "app/api/stt/route.ts"), "utf8");
    if (route.includes("NEXT_PUBLIC_SPEECH_TO_TEXT"))
      throw new Error("the STT key must never be a NEXT_PUBLIC_ variable");
    seen.push("ok");
  } finally {
    delete process.env.SPEECH_TO_TEXT;
  }
  assert.ok(seen.length === 1);
});

test("no key means no call and no transcript - typing is the honest fallback", async () => {
  const { transcribeAudio } = await import(FRONTEND + "/lib/speech.ts");
  delete process.env.SPEECH_TO_TEXT;
  const result = await transcribeAudio(new Uint8Array([1]).buffer, "audio/webm");
  assert.equal(result, null, "without a key, nothing is transcribed and nothing is invented");
});

test("the request pins Nova-3 and the Deepgram listen endpoint, key held server-side", async () => {
  const { transcribeAudio, setSpeechFetcherForTests } = await import(FRONTEND + "/lib/speech.ts");
  process.env.SPEECH_TO_TEXT = "test-key";
  let calledUrl = "";
  let calledAuth = "";
  let calledType = "";
  setSpeechFetcherForTests((async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    calledAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    calledType = String((init?.headers as Record<string, string>)?.["Content-Type"] ?? "");
    return new Response(JSON.stringify({
      results: { channels: [{ alternatives: [{ transcript: "I moved here for work" }] }] },
    }), { status: 200 });
  }) as unknown as typeof fetch);
  try {
    const t = await transcribeAudio(new Uint8Array([1, 2, 3]).buffer, "audio/webm");
    assert.equal(t?.text, "I moved here for work", "the transcript is what Deepgram returned");
    assert.ok(calledUrl.startsWith("https://api.deepgram.com/v1/listen"), `called ${calledUrl}`);
    assert.ok(calledUrl.includes("model=nova-3"), "PM named Deepgram Nova-3 - the model must be pinned");
    assert.equal(calledAuth, "Token test-key");
    assert.equal(calledType, "audio/webm");
  } finally {
    setSpeechFetcherForTests(null);
    delete process.env.SPEECH_TO_TEXT;
  }
});

test("a Deepgram failure returns null - never a stand-in transcript", async () => {
  const { transcribeAudio, setSpeechFetcherForTests } = await import(FRONTEND + "/lib/speech.ts");
  process.env.SPEECH_TO_TEXT = "test-key";
  setSpeechFetcherForTests((async () =>
    new Response("boom", { status: 500 })) as unknown as typeof fetch);
  try {
    const t = await transcribeAudio(new Uint8Array([1]).buffer, "audio/webm");
    assert.equal(t, null, "a 500 means no transcript; the person types instead");
  } finally {
    setSpeechFetcherForTests(null);
    delete process.env.SPEECH_TO_TEXT;
  }
});

test("the route requires a session and never invents a transcript", async () => {
  const src = readFileSync(resolve(FRONTEND, "app/api/stt/route.ts"), "utf8");
  if (!src.includes("requireUser"))
    throw new Error("/api/stt must require a session - it spends money on every call (PM 2026-12-08 sweep)");
  if (!src.includes("503"))
    throw new Error("an unavailable transcription must be a 503, never a fake 200 transcript");
  /* PM instruction 2026-12-08, verbatim: "remove this button from ALL
     THE UI screens only. Don't remove the backedn or model logic..
     Speech to text is ok." SUPERSEDED for exactly one screen by PM
     2026-12-09, verbatim: "Only in Tell Me About Yourself, we will
     have the mic option. And when the user speaks in mic, his text
     will be converted to speech and populated in the Tell Me About
     Yourself text box, just the way the user has spoken." The mic is
     back on the onboarding page for the about_you question alone; it
     must not appear on any other question or any other screen. */
  const page = readFileSync(resolve(FRONTEND, "app/onboarding/page.tsx"), "utf8");
  const micUses = (page.match(/<MicButton/g) ?? []).length;
  if (micUses !== 1)
    throw new Error(`the mic must appear exactly once on the onboarding page (about_you only), found ${micUses}`);
  if (!/q\.key === "about_you" && \(\s*<MicButton/.test(page))
    throw new Error("the mic must be guarded by q.key === \"about_you\" - Tell Me About Yourself is the only question with a mic (PM 2026-12-09)");
  if (page.includes("SAMPLE_SPEECH[q.key]"))
    throw new Error("the canned stand-in transcript is back - a transcript the person never spoke must never be stored");
  const onb = readFileSync(resolve(FRONTEND, "lib/onboarding.ts"), "utf8");
  if (onb.includes("export const SAMPLE_SPEECH"))
    throw new Error("SAMPLE_SPEECH must stay deleted; the mic is real now");
});

test("the STT backend stays whole though no screen offers the per-question mic", async () => {
  const mic = readFileSync(resolve(FRONTEND, "components/MicButton.tsx"), "utf8");
  if (!mic.includes("/api/stt")) throw new Error("the mic must post to the server route, not to Deepgram from the browser");
  if (mic.includes("api.deepgram.com"))
    throw new Error("the browser must never call Deepgram directly - the key would have to ship to the client");
  if (!mic.includes("onTranscript"))
    throw new Error("the transcript must be handed back to the answer box, where the person can edit it before saving");
  const example = readFileSync(resolve(FRONTEND, "..", "..", ".env.example"), "utf8");
  if (!example.includes("SPEECH_TO_TEXT="))
    throw new Error(".env.example must document SPEECH_TO_TEXT like the other server keys");
});
