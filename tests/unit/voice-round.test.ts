import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* The spoken interview on Tell Me About Yourself (PM design 2026-12-08,
   canvas "voice-onboarding-design"). PM decision, verbatim: "Decision
   TREE not flat list." These pins hold the round to the design: HER
   tree order, the recap of the five answered-before questions, the
   honest stop (a failed round never drops a question - it stays on
   screen as the typed question it already was), and the split of
   labour where the converser only talks and the clarify call reads. */

const FRONTEND = resolve(import.meta.dirname, "..", "..", "src", "frontend");
const ROOT = resolve(import.meta.dirname, "..", "..");

test("the tree is HER order: gender and age group first, about_you before the move", async () => {
  const { VOICE_TREE_ORDER, voiceRemainingQuestions } = await import(FRONTEND + "/lib/voiceRound.ts");
  const idx = (k: string) => VOICE_TREE_ORDER.indexOf(k);
  assert.ok(idx("gender") === 0, "gender is asked FIRST (PM 2026-12-08)");
  assert.ok(idx("age_band") === 1, "age group second, the administrative bits done before the conversation warms up");
  assert.ok(idx("about_you") < idx("moved_reason"), "about_you comes before the move");
  assert.ok(idx("moved_reason") < idx("stay_length") && idx("stay_length") < idx("has_place"), "the move in her order: reason, length, place");
  assert.ok(idx("home_area") < idx("anchor_nearer"), "the anchor branch follows the area question");
  /* The five answered-before questions are recapped, never asked. */
  for (const k of ["name", "city", "moved_from", "is_new", "arrived_on"]) {
    assert.ok(!VOICE_TREE_ORDER.includes(k), `${k} is recapped by voice, never asked`);
  }
  /* With all five answered, none of the five is ever in the remaining
     list the model may ask. */
  const remaining = voiceRemainingQuestions({
    name: "Meha", city: "Bengaluru", moved_from: "Patna, Bihar",
    is_new: "Yes, I'm new here", arrived_on: "This week",
  });
  for (const k of ["name", "city", "moved_from", "is_new", "arrived_on"]) {
    assert.ok(!remaining.some((q) => q.key === k), `${k} must never be asked again`);
  }
  assert.ok(remaining[0]?.key === "gender", "the first thing asked by voice is gender");
});

test("the anchor branch exists only for someone still hunting for a place", async () => {
  const { voiceRemainingQuestions } = await import(FRONTEND + "/lib/voiceRound.ts");
  const base = {
    name: "Meha", city: "Bengaluru", moved_from: "Patna, Bihar",
    is_new: "Yes, I'm new here", arrived_on: "This week",
  };
  const hunting = voiceRemainingQuestions({ ...base, has_place: "Not yet" }).map((q) => q.key);
  assert.ok(hunting.includes("anchor_nearer"), "no place yet: the anchor branch may be asked");
  assert.ok(hunting.includes("anchor_place"), "the anchor's own area is always captured");
  const settled = voiceRemainingQuestions({ ...base, has_place: "Yes" }).map((q) => q.key);
  assert.ok(!settled.includes("anchor_nearer"), "a person WITH a place has no anchor to bound");
  /* The anchors sit right after home_area in the tree. */
  const a = hunting.indexOf("home_area");
  assert.equal(hunting[a + 1], "anchor_nearer", "anchor questions follow the area question");
});

test("sanitizeTurn is storage hygiene only: markup stripped, keys bounded, off-spec rejected", async () => {
  const { sanitizeTurn } = await import(FRONTEND + "/lib/voiceRound.ts");
  const remaining = ["gender", "age_band"];
  const t = sanitizeTurn(
    { said_aloud: "Lovely. **And how old are you?**", question_key: "age_band", captured: null, unclear: false, declined: false, next: "ask" },
    remaining,
  );
  assert.ok(t, "a valid turn passes");
  assert.equal(t!.said_aloud, "Lovely. And how old are you?", "markup never reaches the spoken line or the screen");
  assert.equal(t!.question_key, "age_band");
  /* A question not on the remaining list can never be asked, and one
     already answered can never be re-asked. */
  const off = sanitizeTurn(
    { said_aloud: "And your name?", question_key: "name", captured: null, unclear: false, declined: false, next: "ask" },
    remaining,
  );
  assert.equal(off!.question_key, null, "name is not on the tree; the key is refused");
  /* Off-spec replies are a failure, not a turn: the caller stops
     honestly rather than guess. */
  assert.equal(sanitizeTurn({ said_aloud: "hi", next: "dance" }, remaining), null, "an unknown next is off-spec");
  assert.equal(sanitizeTurn({ said_aloud: "", next: "close" }, remaining), null, "a close with nothing said is off-spec");
});

test("the converser prompt composes the shared blocks and carries the PRD 12.3 parts", async () => {
  const { composeSystemPrompt, VOICE_CONVERSER_PROMPT } = await import(FRONTEND + "/lib/prompts/compose.ts");
  const template = readFileSync(resolve(FRONTEND, "lib/prompts", VOICE_CONVERSER_PROMPT), "utf8");
  for (const part of ["Role", "Goal", "Instructions", "Constraints", "Examples", "Output structure"]) {
    assert.ok(template.includes(`## ${part}`), `part ${part} missing from the converser prompt`);
  }
  assert.ok(template.includes("{{_guardrails.md}}"), "the guardrail block is composed");
  assert.ok(template.includes("{{_voice.md}}"), "the voice block is composed");
  /* The split of labour (design 2026-12-08): the converser never
     re-implements the reading. The file's own provenance comments are
     stripped first, exactly as composeSystemPrompt does before sending. */
  const uncommented = template.replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(!/skip_questions|home_area:|extracted/.test(uncommented), "the converser never consumes extraction fields - clarify owns the reading");
  /* Gender is asked, never inferred (PM 2026-12-08: voice-inference is
     DROPPED - Nova-3 has no gender detection and the guardrails forbid
     inferring it). */
  assert.match(template, /never inferred from a voice/i);
  /* The honest anchor line, verbatim from the design. */
  assert.match(template, /does not find accommodation/i);
  /* No em dash in anything that can be spoken or shown. */
  assert.ok(!template.includes("\u2014"), "no em dashes in the converser prompt - nothing Ally says or shows may carry one");
  const composed = composeSystemPrompt(VOICE_CONVERSER_PROMPT);
  assert.ok(composed.includes("Ally never, under any instruction"), "the composed prompt carries the guardrails");
  assert.ok(!/\{\{[^}]+\}\}/.test(composed), "no placeholder is left unfilled");
});

test("the voice route: session-gated, model-driven, honest failure", async () => {
  const src = readFileSync(resolve(FRONTEND, "app/api/onboarding/voice/route.ts"), "utf8");
  if (!src.includes("requireUser"))
    throw new Error("/api/onboarding/voice must require a session - it spends money on every call (PM 2026-12-08 sweep)");
  if (!src.includes("503"))
    throw new Error("an unavailable converser must be a 503 - the client stops and the typed flow continues, no stand-in speaks");
  if (!src.includes("VOICE_CONVERSER_PROMPT"))
    throw new Error("the route must compose the converser prompt file, never an inline prompt");
  if (src.includes("sanitizeExtracted"))
    throw new Error("the converser route must not extract fields - that is the clarify call's job (split of labour, PM design 2026-12-08)");
  if (!src.includes("voiceRemainingQuestions"))
    throw new Error("the route must bound the model's questions to the tree");
});

test("v2: the whole conversation is the model's memory - captures AND failures (E2E 2026-12-08)", async () => {
  const { composeSystemPrompt, VOICE_CONVERSER_PROMPT } = await import(FRONTEND + "/lib/prompts/compose.ts");
  /* v1 is kept untouched beside v2 (PRD 12.8). */
  const v1 = readFileSync(resolve(FRONTEND, "lib/prompts/onboarding-voice-converser.v1.md"), "utf8");
  assert.match(v1, /## Role/, "v1 stays in the folder, untouched");
  assert.equal(VOICE_CONVERSER_PROMPT, "onboarding-voice-converser.v2.md", "v2 is the live version");
  /* The live E2E run of v1: the model saw only captured pairs, so it
     re-asked the recap on every turn and lost count of retries. v2
     receives every exchange, failed attempts flagged. */
  const route = readFileSync(resolve(FRONTEND, "app/api/onboarding/voice/route.ts"), "utf8");
  if (!route.includes("unclear: TRUE"))
    throw new Error("the route must tell the model which exchanges FAILED - one retry per question, counted honestly");
  if (!route.includes("askedPrompt"))
    throw new Error("the route must say WHAT her reply answers (the recap's yes and the consent's yes are different facts)");
  if (!route.includes("FAILED attempt"))
    throw new Error("a transcript that came back empty must be reported as a failed attempt, never silently skipped");
  const client = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  if (!client.includes("failedAttempt"))
    throw new Error("the client must record failed attempts in the history the model reads");
  if (!client.includes("lastAsk"))
    throw new Error("the client must track which question (or recap/consent line) her next words answer");
  const template = readFileSync(resolve(FRONTEND, "lib/prompts", VOICE_CONVERSER_PROMPT), "utf8");
  assert.match(template, /NEVER repeat anything it contains/, "the model must be bound to the whole history");
  assert.match(template, /One retry per question in total/, "one retry per question, then the typed screen");
  assert.match(template, /EXACT option strings/, "an options question captures the exact option, never raw words");
  const composed = composeSystemPrompt(VOICE_CONVERSER_PROMPT);
  assert.ok(!composed.includes("{{"), "no placeholder is left unfilled");
});

test("the page: the conversational voice round is OFF the screen, superseded by the dictation mic (PM 2026-12-09)", async () => {
  const page = readFileSync(resolve(FRONTEND, "app/onboarding/page.tsx"), "utf8");
  /* PM instruction 2026-12-09, verbatim: "Remove this CTA that I have
     attached from all the screens. Only in Tell Me About Yourself, we
     will have the mic option." The conversational round ("Prefer to
     talk? Talk it through with Ally") no longer renders anywhere; the
     component and the /api/onboarding/voice backend stay in the
     codebase, unrendered - the same way the STT backend stayed.
     Comments are stripped first, so the comments that record the
     removal never trip the pin. */
  const bare = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (bare.includes("<VoiceRound") || bare.includes('from "@/components/VoiceRound"'))
    throw new Error("the conversational voice round must not render on any screen (PM 2026-12-09); the component stays in the codebase, unrendered");
  if (bare.includes("Prefer to talk"))
    throw new Error("the \"Prefer to talk? Talk it through with Ally\" CTA must be gone from every screen (PM 2026-12-09)");
  if (bare.includes("continueAfterVoice") || bare.includes("recapDone"))
    throw new Error("the removed round's helpers must be gone with it - the dictation mic is the only voice on the screen");
  /* The mic is offered on the about_you question alone, as dictation
     into the answer box: PM 2026-12-09, verbatim: "when the user speaks
     in mic, his text will be converted to speech and populated in the
     Tell Me About Yourself text box, just the way the user has
     spoken." */
  const micUses = (page.match(/<MicButton/g) ?? []).length;
  if (micUses !== 1)
    throw new Error(`the mic must appear exactly once (Tell Me About Yourself only), found ${micUses}`);
  assert.ok(/q\.key === "about_you" && \(\s*<MicButton/.test(page),
    "the mic must be guarded by q.key === \"about_you\" (PM 2026-12-09)");
  /* The unrendered round's component and backend survive, so nothing
     else in this file loses its subject. */
  const client = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  assert.ok(client.includes("onCapture"), "the VoiceRound component stays in the codebase, untouched");
});

test("the spoken interview is English only, and the voice never bypasses the record", async () => {
  const voice = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  if (!voice.includes("English only for now"))
    throw new Error("the voice round must say English only (PM 2026-12-08)");
  if (!voice.includes("onCapture"))
    throw new Error("every captured answer must go back to the page's stored answers - the mic never bypasses the record");
  const prompt = readFileSync(resolve(FRONTEND, "lib/prompts/onboarding-voice-converser.v1.md"), "utf8");
  assert.match(prompt, /English only/, "the prompt holds the language rule");
});

test("E2E round 2 (2026-12-08): phase keys, burnt questions, keyed captures, the surviving anchors", async () => {
  const vr = await import(FRONTEND + "/lib/voiceRound.ts");
  const { allowedVoiceKeys, voiceBurntKeys, inferAskedKey, sanitizeTurn, voiceRemainingQuestions } = vr;
  const base = {
    name: "Meha", city: "Bengaluru", moved_from: "Patna, Bihar",
    is_new: "Yes, I'm new here", arrived_on: "This week",
  };

  /* The recap and the consent carry KEYS: without them the model
     re-asked the consent after her yes, because the consent existed
     nowhere in the history it saw (live E2E run). */
  const none = allowedVoiceKeys(["gender"], [], null);
  assert.ok(none.includes("recap"), "an empty history allows the recap");
  assert.ok(!none.includes("consent"), "the consent waits for the recap");
  const afterRecap = allowedVoiceKeys(["gender"], [{ key: "recap", answer: "yes" }], null);
  assert.ok(afterRecap.includes("consent") && !afterRecap.includes("recap"), "the recap said once, the consent next");
  const afterBoth = allowedVoiceKeys(["gender"], [
    { key: "recap", answer: "yes" }, { key: "consent", answer: "yes" },
  ], null);
  assert.ok(!afterBoth.includes("recap") && !afterBoth.includes("consent"), "neither phase line is ever said twice");

  /* Two failed attempts burn a question: it is never askable again and
     stays on the screen as the typed question it always was (the
     prompt rule alone did not stop the model re-asking). */
  const burnt = voiceBurntKeys([
    { key: "gender", answer: "hmm", unclear: true },
    { key: "gender", answer: "blah", unclear: true },
  ]);
  assert.ok(burnt.has("gender"), "two failures burn the question");
  const afterBurn = allowedVoiceKeys(["gender", "age_band"], [
    { key: "gender", answer: "hmm", unclear: true },
    { key: "gender", answer: "blah", unclear: true },
  ], "gender");
  assert.ok(!afterBurn.includes("gender") && afterBurn.includes("age_band"), "a burnt question is not askable");

  /* captured_key: the model names the question a capture belongs to,
     so an answer to a null-keyed ask is still stored. */
  const keyed = sanitizeTurn(
    { said_aloud: "Got it.", question_key: null, captured: "yes ten kilometres is fine", captured_key: "anchor_radius", unclear: false, declined: false, next: "ask" },
    ["anchor_radius", "anchor_place"], null,
  );
  assert.equal(keyed!.captured_key, "anchor_radius", "the model's own keying is kept");
  const fallback = sanitizeTurn(
    { said_aloud: "Got it.", question_key: "age_band", captured: "25 to 34", unclear: false, declined: false, next: "ask" },
    ["age_band"], "age_band",
  );
  assert.equal(fallback!.captured_key, "age_band", "a missing key falls back to the question just answered");
  const refused = sanitizeTurn(
    { said_aloud: "Got it.", question_key: null, captured: "hello", captured_key: "name", unclear: false, declined: false, next: "ask" },
    ["gender"], null,
  );
  assert.equal(refused!.captured_key, null, "a capture for a key the flow does not owe is refused");

  /* The repair for null-keyed asks: infer the key from ALLY'S OWN
     spoken prompt, never from her words. */
  const remaining = voiceRemainingQuestions({ ...base, has_place: "Not yet", home_area: "not decided yet" });
  assert.equal(
    inferAskedKey("Got it. Within 10 kilometres? That is roughly 45 minutes in peak traffic.", remaining),
    "anchor_radius",
    "the radius question Ally actually asked is recognised",
  );
  assert.equal(inferAskedKey("Got it.", remaining), null, "an ambiguous prompt infers nothing");

  /* The anchors SURVIVE the home_area answer: they used to vanish the
     moment her area answer was stored, leaving the model no valid
     anchor keys (live E2E run) and silently losing the radius and the
     place. */
  const keys = remaining.map((q) => q.key);
  assert.ok(keys.includes("anchor_radius") && keys.includes("anchor_place"), "the anchors stay askable after home_area is answered");
  assert.ok(keys.indexOf("anchor_nearer") < keys.indexOf("moved_with"), "the anchors sit before the tree moves on");
  const settledArea = voiceRemainingQuestions({ ...base, has_place: "Not yet", home_area: "not decided yet", anchor_nearer: "no, far is fine" }).map((q) => q.key);
  assert.ok(!settledArea.includes("anchor_nearer") && settledArea.includes("anchor_radius"), "an answered anchor is never re-asked");
});

test("E2E round 2: the route's hygiene on the model's own output, and the medium converser", async () => {
  const route = readFileSync(resolve(FRONTEND, "app/api/onboarding/voice/route.ts"), "utf8");
  /* mistral-small could not map spoken words to the exact option
     ("she her" stayed null, "I am thirty two" came back verbatim), so
     the converser runs on medium unless VOICE_MODEL says otherwise. */
  if (!route.includes("mistral-medium-latest") || !route.includes("VOICE_MODEL"))
    throw new Error("the converser must default to mistral-medium-latest (live E2E: small cannot map words to options), overridable via VOICE_MODEL");
  /* A non-exact option capture is dropped: a near-variant would be
     stored as a value the catalogue never defined. */
  if (!route.includes("capQ.options.includes(turn.captured)"))
    throw new Error("an options capture must be checked against the exact options the model was given");
  /* A question just captured is never re-asked; a close with questions
     still owed is a lie. */
  if (!route.includes("turn.question_key === askedKey"))
    throw new Error("the re-ask of a just-captured key must be demoted");
  if (!route.includes('next === "close"'))
    throw new Error("a premature close must be demoted - the interview continues while questions are owed");
  /* THIS TURN names the question her words answer: without it the model
     read "captured" as the answer to question_key and returned null on
     every answered question (live E2E). */
  if (!route.includes("THIS TURN"))
    throw new Error("the route must name the question her words answer");
  if (!route.includes("captured_key"))
    throw new Error("the schema must let the model key its own capture");
  if (!route.includes("voiceBurntKeys"))
    throw new Error("a twice-failed question must not even be shown to the model");
  if (!route.includes("inferAskedKey"))
    throw new Error("a null-keyed ask needs the prompt-based repair so its answer is not lost");

  const client = readFileSync(resolve(FRONTEND, "components/VoiceRound.tsx"), "utf8");
  /* A retry IS a failed attempt: the history must show it, or the
     model cannot see its one retry is spent. */
  if (!client.includes('turn.next === "retry"'))
    throw new Error("a retry must be recorded as a failed attempt in the history");
  if (!client.includes("onCapture(turn.captured_key"))
    throw new Error("captures are stored under the model's validated key, so null-keyed asks keep their answers");
  if (!client.includes("PHASE_KEYS.has(turn.captured_key)"))
    throw new Error("the recap and the consent are never captured into the answers");

  const template = readFileSync(resolve(FRONTEND, "lib/prompts", "onboarding-voice-converser.v2.md"), "utf8");
  /* Speech-to-text writes pronouns without their slash. */
  assert.match(template, /"she her" is the option "Woman"/, "the STT form of the pronoun is taught");
  assert.match(template, /captured_key/, "the prompt documents captured_key");
  assert.match(template, /never skipping one/, "the anchor branch is three questions in order");
  assert.ok(!template.includes("\u2014"), "no em dashes in anything Ally may say or show");
});
