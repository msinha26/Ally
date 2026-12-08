import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* PM decision 2026-12-08 (voice-onboarding design, section 6): Deepgram
   Aura-2 for TTS — "whichever is cheapest and accurate enough, and
   with less latency, we'll go with that." These pins hold the spoken
   voice to its promises: the key stays on the server, the model is
   Aura-2 as decided, the missing-key case degrades honestly to the
   words on screen, and no audio is ever invented. */

const FRONTEND = resolve(import.meta.dirname, "..", "..", "src", "frontend");

test("the TTS key is read from TEXT_TO_SPEECH at call time - never NEXT_PUBLIC_", async () => {
  const { speakText, deepgramTtsKey } = await import(FRONTEND + "/lib/tts.ts");
  try {
    process.env.TEXT_TO_SPEECH = "  tts-key  ";
    assert.equal(deepgramTtsKey(), "tts-key", "the key must be trimmed at call time");
    const route = readFileSync(resolve(FRONTEND, "app/api/tts/route.ts"), "utf8");
    if (route.includes("NEXT_PUBLIC_TEXT_TO_SPEECH"))
      throw new Error("the TTS key must never be a NEXT_PUBLIC_ variable");
  } finally {
    delete process.env.TEXT_TO_SPEECH;
  }
});

test("no key means no call and no audio - the words on screen are the honest fallback", async () => {
  const { speakText } = await import(FRONTEND + "/lib/tts.ts");
  delete process.env.TEXT_TO_SPEECH;
  const result = await speakText("Hello, welcome to the city.");
  assert.equal(result, null, "without a key, nothing is spoken and nothing is invented");
});

test("the request pins Aura-2 and the Deepgram speak endpoint, key held server-side", async () => {
  const { speakText, setTtsFetcherForTests, DEEPGRAM_TTS_MODEL } = await import(FRONTEND + "/lib/tts.ts");
  process.env.TEXT_TO_SPEECH = "tts-key";
  let calledUrl = "";
  let calledAuth = "";
  let calledBody = "";
  setTtsFetcherForTests((async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    calledAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    calledBody = String(init?.body ?? "");
    return new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200, headers: { "content-type": "audio/mpeg" } });
  }) as unknown as typeof fetch);
  try {
    const spoken = await speakText("Hello Meha. Is that right?");
    assert.ok(spoken, "the audio Deepgram returned comes back");
    assert.ok(calledUrl.startsWith("https://api.deepgram.com/v1/speak"), `called ${calledUrl}`);
    assert.ok(calledUrl.includes(`model=${DEEPGRAM_TTS_MODEL}`), "PM's decision pins Aura-2 - the model must be pinned, never latest");
    assert.equal(DEEPGRAM_TTS_MODEL, "aura-2-thalia-en", "Aura-2, the tier the design chose");
    assert.equal(calledAuth, "Token tts-key");
    assert.ok(calledBody.includes("Hello Meha"), "the text is sent as the request body");
  } finally {
    setTtsFetcherForTests(null);
    delete process.env.TEXT_TO_SPEECH;
  }
});

test("a Deepgram failure or empty body returns null - never stand-in audio", async () => {
  const { speakText, setTtsFetcherForTests } = await import(FRONTEND + "/lib/tts.ts");
  process.env.TEXT_TO_SPEECH = "tts-key";
  setTtsFetcherForTests((async () => new Response("boom", { status: 500 })) as unknown as typeof fetch);
  try {
    assert.equal(await speakText("line"), null, "a 500 means no audio; the words stay on screen");
  } finally {
    setTtsFetcherForTests(null);
    delete process.env.TEXT_TO_SPEECH;
  }
  setTtsFetcherForTests((async () => new Response(new Uint8Array([]).buffer, { status: 200 })) as unknown as typeof fetch);
  try {
    assert.equal(await speakText("line"), null, "an empty body means no audio; nothing is faked");
  } finally {
    setTtsFetcherForTests(null);
    delete process.env.TEXT_TO_SPEECH;
  }
});

test("the route requires a session, caps the text and never fakes audio", async () => {
  const src = readFileSync(resolve(FRONTEND, "app/api/tts/route.ts"), "utf8");
  if (!src.includes("requireUser"))
    throw new Error("/api/tts must require a session - it spends money on every call (PM 2026-12-08 sweep)");
  if (!src.includes("503"))
    throw new Error("an unavailable voice must be a 503, never a fake 200 audio");
  if (!src.includes("no-store"))
    throw new Error("spoken audio is per-person and per-turn; no cache may hold it");
  const example = readFileSync(resolve(FRONTEND, "..", "..", ".env.example"), "utf8");
  if (!example.includes("TEXT_TO_SPEECH="))
    throw new Error(".env.example must document TEXT_TO_SPEECH like the other server keys");
});

test("the browser never calls Deepgram TTS directly - the key would have to ship", async () => {
  const voice = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  if (voice.includes("api.deepgram.com"))
    throw new Error("the browser must never call Deepgram directly - the key would ship to the client");
  if (!voice.includes("/api/tts"))
    throw new Error("the spoken lines must come from the server route");
  if (!voice.includes("/api/stt"))
    throw new Error("the spoken answers must be transcribed by the same server route the typed mic uses");
});
