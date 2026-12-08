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

test("the page: the voice round lives ON the Tell Me About Yourself screen", async () => {
  const page = readFileSync(resolve(FRONTEND, "app/onboarding/page.tsx"), "utf8");
  if (!page.includes("VoiceRound"))
    throw new Error("the onboarding screen must offer the spoken interview");
  /* Corrections commit at the Next button (PM 2026-12-08, verbatim). */
  if (!page.includes("continueAfterVoice"))
    throw new Error("the transcript card must have the Continue that commits corrections (PM: corrections commit at the Next button)");
  /* The mic is offered only once the five recapped answers exist. */
  if (!page.includes("recapDone"))
    throw new Error("the voice interview must wait for the five recapped answers - they are recapped, never asked");
  /* A spoken addition is appended, never overwriting. */
  const append = page.match(/\$\{a\[key\] \?\? ""\} \$\{t\}/);
  assert.ok(append, "a spoken addition on the transcript card must be appended below the pair, never overwrite the original words");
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
