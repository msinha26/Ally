import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* PM decision 2026-12-08, on the voice-onboarding design (canvas
   "voice-onboarding-design", section 6), verbatim: "whichever is
   cheapest and accurate enough, and with less latency, we'll go with
   that." Deepgram Aura-2 won on the numbers ($30 per 1M characters
   against ElevenLabs Flash's $40, the same latency band, the same
   console as the Nova-3 STT key already in SPEECH_TO_TEXT).

   These pins hold Ally's spoken voice to its promises: the key stays
   on the server, the model is Aura-2 Thalia as the design chose, a
   failure degrades honestly to the words on screen, and no audio is
   ever faked. */

const FRONTEND = resolve(import.meta.dirname, "..", "..", "src", "frontend");

test("the key is read from TEXT_TO_SPEECH at call time - never NEXT_PUBLIC_", async () => {
  const { deepgramTtsKey } = await import(FRONTEND + "/lib/tts.ts");
  process.env.TEXT_TO_SPEECH = "  test-key  ";
  try {
    assert.equal(deepgramTtsKey(), "test-key", "the key must be trimmed at call time");
  } finally {
    delete process.env.TEXT_TO_SPEECH;
  }
  const route = readFileSync(resolve(FRONTEND, "app/api/tts/route.ts"), "utf8");
  if (route.includes("NEXT_PUBLIC_TEXT_TO_SPEECH"))
    throw new Error("the TTS key must never be a NEXT_PUBLIC_ variable");
});

test("no key means no audio - the words on screen are the honest fallback", async () => {
  const { speakText } = await import(FRONTEND + "/lib/tts.ts");
  delete process.env.TEXT_TO_SPEECH;
  const result = await speakText("Hello Meha.");
  assert.equal(result, null, "without a key, nothing is spoken and no audio is invented");
});

test("the request pins Aura-2 Thalia and the Deepgram speak endpoint, key held server-side", async () => {
  const { speakText, setTtsFetcherForTests, DEEPGRAM_TTS_MODEL } = await import(FRONTEND + "/lib/tts.ts");
  assert.equal(DEEPGRAM_TTS_MODEL, "aura-2-thalia-en", "the design chose Deepgram Aura-2, Thalia voice - the model must be pinned");
  process.env.TEXT_TO_SPEECH = "test-key";
  let calledUrl = "";
  let calledAuth = "";
  setTtsFetcherForTests((async (url: string | URL, init?: RequestInit) => {
    calledUrl = String(url);
    calledAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    return new Response(new Uint8Array([1, 2, 3]).buffer, {
      status: 200,
      headers: { "content-type": "audio/mpeg" },
    });
  }) as unknown as typeof fetch);
  try {
    const spoken = await speakText("Hello Meha.");
    assert.ok(spoken, "the audio Deepgram returned comes back");
    assert.ok(calledUrl.startsWith("https://api.deepgram.com/v1/speak"), `called ${calledUrl}`);
    assert.ok(calledUrl.includes("model=aura-2-thalia-en"), "the model must be pinned in the request");
    assert.equal(calledAuth, "Token test-key");
  } finally {
    setTtsFetcherForTests(null);
    delete process.env.TEXT_TO_SPEECH;
  }
  /* The browser never calls Deepgram directly: the client posts to the
     server route, which alone holds the key. */
  const client = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  if (client.includes("api.deepgram.com"))
    throw new Error("the browser must never call Deepgram directly - the key would have to ship to the client");
  if (!client.includes('"/api/tts"'))
    throw new Error("the voice round must fetch the server route for Ally's spoken audio");
});

test("a Deepgram failure returns null - never stand-in audio", async () => {
  const { speakText, setTtsFetcherForTests } = await import(FRONTEND + "/lib/tts.ts");
  process.env.TEXT_TO_SPEECH = "test-key";
  setTtsFetcherForTests((async () =>
    new Response("boom", { status: 500 })) as unknown as typeof fetch);
  try {
    const spoken = await speakText("Hello Meha.");
    assert.equal(spoken, null, "a 500 means no audio; the words stay on the screen");
  } finally {
    setTtsFetcherForTests(null);
    delete process.env.TEXT_TO_SPEECH;
  }
});

test("the route requires a session and degrades honestly to a 503", async () => {
  const src = readFileSync(resolve(FRONTEND, "app/api/tts/route.ts"), "utf8");
  if (!src.includes("requireUser"))
    throw new Error("/api/tts must require a session - it spends money on every call (PM 2026-12-08 sweep)");
  if (!src.includes("503"))
    throw new Error("an unavailable voice must be a 503, never a fake 200 audio");
  if (!src.includes("no-store"))
    throw new Error("spoken audio is per-person and per-turn; no cache may hold it");
  const { MAX_TTS_CHARS } = await import(FRONTEND + "/lib/tts.ts");
  if (!(MAX_TTS_CHARS > 0 && MAX_TTS_CHARS <= 500))
    throw new Error("a ceiling must keep a runaway reply from being paid for twice");
});

test(".env.example documents TEXT_TO_SPEECH like the other server keys", () => {
  const example = readFileSync(resolve(FRONTEND, "..", "..", ".env.example"), "utf8");
  if (!example.includes("TEXT_TO_SPEECH="))
    throw new Error(".env.example must document TEXT_TO_SPEECH like the other server keys");
});
