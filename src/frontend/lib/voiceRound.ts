/* ===========================================================================
   lib/voiceRound.ts — the shape of the spoken onboarding interview.

   PM decision 2026-12-08 (design canvas "voice-onboarding-design"):
   the voice conversation happens ON the Tell Me About Yourself screen.
   The five questions answered before the mic (name, city, moved_from,
   is_new, arrived_on) are recapped, never asked. What the voice round
   captures is the person's VERBATIM words, stored exactly like a typed
   answer, read by the same /api/clarify review, and shown on screen as
   the record. A question the voice round could not capture (refused,
   unclear twice, no answer, STT failure) is never dropped: it appears
   on the screen afterwards as the typed question it always was.

   PM 2026-12-08, verbatim: "Decision TREE not flat list." The order
   below is HER tree: gender and age group first ("The two
   administrative bits are done before the conversation warms up"),
   then about_you, then the move (moved_reason, stay_length,
   has_place), then the area branch with the simplified anchor. The
   MODEL picks the branch from the answers (PM rule 2026-12-04: no
   deterministic rule analyses her words); this module only supplies
   the ORDER the tree walks and the anchor questions the tree may ask,
   the same way the typed flow supplies the catalogue.
   =========================================================================== */

import {
  applicableFor, type Answers,
} from "./onboarding.ts";

/* The anchor branch, PM 2026-12-08 ("simplified area anchor, replaces
   the distance-band read-out"). These are VOICE questions: they are not
   part of the typed catalogue, because the answers live as free text in
   the draft and the housing panel that will read them is explicitly a
   LATER build (PM 2026-12-08: "App changes to build LATER (design only
   now)"). They are asked only on the branch where the person has no
   place yet; the converser asks them in order, and the honest line
   closes the branch: "Ally does not find accommodation, but locals in
   those areas know which is better." */
export const ANCHOR_QUESTIONS = [
  {
    key: "anchor_nearer",
    prompt: "Would you want to stay nearer your school, college or office?",
  },
  {
    key: "anchor_radius",
    prompt: "How near - within 10 kilometres? That is roughly 45 minutes in peak traffic.",
  },
  {
    key: "anchor_place",
    prompt: "Which office or college is it, and which area is it in?",
  },
] as const;

export type AnchorKey = (typeof ANCHOR_QUESTIONS)[number]["key"];

/** The five answered-before questions: recapped by the converser, never
    asked again (PM design 2026-12-08). */
export const RECAP_KEYS = ["name", "city", "moved_from", "is_new", "arrived_on"] as const;

/** The two spoken turns that are not catalogue questions: the recap and
    the consent. They carry KEYS so the conversation state stays honest:
    once the history holds a "recap" (or "consent") entry, that line was
    said and can never be said again. Found live in the 2026-12-08 E2E
    run of v2: with question_key null on those turns, the consent
    existed nowhere in the history the model saw, and the model
    re-asked the consent after her yes. */
export const VOICE_PHASE_KEYS = ["recap", "consent"] as const;

/** The keys the converser may put in question_key THIS turn: the
    remaining tree questions, plus the phase keys not yet spoken. The
    recap only before any recap exchange exists; the consent once the
    recap has been answered (or is being answered this turn) and the
    consent has not been said. This bounds Ally's OWN lines exactly the
    way the remaining list bounds the questions; it never reads HER
    words (PM rule 2026-12-04: no deterministic layer). */
/** The questions whose retry is spent: two failed attempts in the
    history (unclear entries, STT failures included) burn a question.
    Found live in the 2026-12-08 E2E run: with the rule in the prompt
    alone, the model still re-asked a question after two failures. A
    burnt question is never askable again in the voice round - it stays
    on the screen as the typed question it always was. */
export function voiceBurntKeys(history: { key: string; unclear?: boolean }[]): Set<string> {
  const failures = new Map<string, number>();
  for (const h of history) {
    if (!h.unclear || !h.key) continue;
    failures.set(h.key, (failures.get(h.key) ?? 0) + 1);
  }
  return new Set([...failures.entries()].filter(([, n]) => n >= 2).map(([k]) => k));
}

export function allowedVoiceKeys(
  remainingKeys: string[],
  history: { key: string; unclear?: boolean }[],
  askedKey: string | null,
): string[] {
  const said = new Set(history.map((h) => h.key));
  const burnt = voiceBurntKeys(history);
  const out = remainingKeys.filter((k) => !burnt.has(k));
  if (!said.has("recap")) out.push("recap");
  if (!said.has("consent") && (said.has("recap") || askedKey === "recap")) out.push("consent");
  return out;
}

/** The tree order the interview walks. Keys the flow does not reach (a
    question the person's answers never select, an anchor on the wrong
    branch) are simply absent from what the caller sends. */
export const VOICE_TREE_ORDER: string[] = [
  "gender",
  "age_band",
  "about_you",
  "moved_reason",
  "stay_length",
  "has_place",
  "home_area",
  ...ANCHOR_QUESTIONS.map((a) => a.key),
  "moved_with",
  "languages",
  "marital_status",
  "native_place",
  "occupation",
  "passion",
  "food_veg",
  "food_drink",
  "weekdays",
  "weekends",
  "free_time",
  "hopes",
  "meeting_people",
  "absolute_nos",
  "spend_max",
  "looking_for",
  "open_to_meet",
  "checkin_ok",
  "helper_role",
];

/** The questions the voice round may still ask, in HER tree order: the
    applicable catalogue minus everything already answered, plus the
    anchor branch when the person has not found a place. The MODEL picks
    which one is next and which branch runs (PM rule 2026-12-04); this
    list only bounds the choice — a question not on it can never be
    asked, and nothing already answered can be asked twice. */
export function voiceRemainingQuestions(a: Answers): { key: string; prompt: string; options?: string[]; multi?: boolean }[] {
  const answered = new Set(Object.keys(a).filter((k) => (a[k] ?? "").trim() !== ""));
  const flow = applicableFor(a).filter((q) => !q.mandatory || !RECAP_KEYS.includes(q.key as never));
  /* The mandatory five are answered before the mic ever appears; the
     other mandatory questions (about_you, looking_for) ARE asked by
     voice, exactly like the typed flow asks them. */
  const out: { key: string; prompt: string; options?: string[]; multi?: boolean }[] = [];
  for (const key of VOICE_TREE_ORDER) {
    if (answered.has(key)) continue;
    if (key.startsWith("anchor_")) continue; /* placed after home_area below */
    const q = flow.find((x) => x.key === key);
    if (!q) continue;
    const prompt = q.promptFor?.(a) ?? q.prompt;
    out.push({
      key,
      prompt,
      options: q.type === "choice" || q.type === "multi" || q.type === "boolean"
        ? (q.optionsFor?.(a) ?? q.options)
        : undefined,
      /* A multi-select answer may join several options, so the exact
         one-of check does not apply to it. */
      multi: q.type === "multi",
    });
  }
  /* The anchor branch exists only for someone still hunting: a person
     who HAS a place (has_place "Yes") has no anchor to bound. The
     anchors stay on the list WHILE UNANSWERED even after home_area is
     captured - found live in the 2026-12-08 E2E run: they used to be
     pushed only while home_area was unanswered, so the moment her
     area answer was stored they vanished from the list, the model had
     NO valid anchor keys for its next turns, and it was forced to ask
     the radius and the place with question_key null, losing those
     answers. Whether the branch runs at all on a decided home_area
     answer is the MODEL's call (PM 2026-12-08: the "not decided"
     branch; PM rule 2026-12-04: no deterministic rule reads her
     words): the prompt tells it to skip the anchors when she clearly
     named an area she has decided on. */
  if (a.has_place !== "Yes") {
    const anchors = ANCHOR_QUESTIONS
      .filter((anchor) => !answered.has(anchor.key))
      .map((anchor) => ({ key: anchor.key, prompt: anchor.prompt }));
    if (anchors.length > 0) {
      const homeIdx = out.findIndex((q) => q.key === "home_area");
      const insertAt = homeIdx >= 0
        ? homeIdx + 1
        : out.findIndex((q) => VOICE_TREE_ORDER.indexOf(q.key) > VOICE_TREE_ORDER.indexOf("home_area"));
      out.splice(insertAt >= 0 ? insertAt : out.length, 0, ...anchors);
    }
  }
  return out;
}

/** When the model asks a question with question_key null (the anchor
    follow-ups especially, found live in the 2026-12-08 E2E run) it also
    refuses to name captured_key on the reply turn - it mirrors the key
    it was given. This repair infers the asked key from ALLY'S OWN
    spoken prompt, matching it against the remaining questions by word
    overlap. It never reads the person's words, never invents an
    answer, and only labels the question Ally herself asked: a repair
    of the model's own output, the same class of check as the key list.
    Returns null when no remaining question is a clear (> 0.8, and
    strictly the best) match. */
export function inferAskedKey(
  askedPrompt: string,
  remaining: { key: string; prompt: string }[],
): string | null {
  const tokens = new Set(
    askedPrompt.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean),
  );
  let best: { key: string; score: number } | null = null;
  let second = 0;
  for (const q of remaining) {
    const words = q.prompt.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const hits = words.filter((w) => tokens.has(w)).length;
    const score = hits / words.length;
    if (!best || score > best.score) {
      if (best) second = best.score;
      best = { key: q.key, score };
    } else if (score > second) {
      second = score;
    }
  }
  return best && best.score >= 0.8 && best.score - second > 0.05 ? best.key : null;
}

/** One exchange of the interview, for the converser's memory. The history
    carries EVERY exchange - the recap, the consent, the captured
    answers AND the failed attempts (unclear) - so the model never
    repeats a line it already said and can count retries honestly.
    Found live in the 2026-12-08 E2E run of v1: a history of captures
    alone made the model re-ask the recap on every turn. */
export interface VoiceHistoryEntry {
  /** The question this exchange answered ("" while recapping or asking consent). */
  key: string;
  /** The question as it was asked, for the model's context. */
  question: string;
  /** The person's raw spoken words (or "" when nothing came through). */
  answer: string;
  /** True when the exchange FAILED to capture: a retry may not follow a
      failed attempt (one retry per question, total). */
  unclear?: boolean;
}

/** One turn of the interview, the converser's per-turn JSON (the
    contract the prompt file defines). */
export interface VoiceTurn {
  said_aloud: string;
  question_key: string | null;
  /** The key the captured answer belongs to. The model names it
      itself, because the live 2026-12-08 E2E run showed it will
      sometimes ask a question with question_key null (the anchor
      follow-ups especially) while still capturing the answer
      correctly - without this field those answers were lost. */
  captured_key: string | null;
  captured: string | null;
  unclear: boolean;
  declined: boolean;
  next: "ask" | "retry" | "move_on" | "close" | "stop";
}

/** The honest empty turn, used when the route cannot answer (no key, a
    timeout, a refusal). The voice round STOPS and every question still
    unanswered stays on the screen as the typed questions they already
    were — nothing is captured, nothing is skipped, no deterministic
    stand-in speaks (PM rule 2026-12-04: no deterministic layer during
    onboarding). */
export function stoppedTurn(): VoiceTurn {
  return { said_aloud: "", question_key: null, captured_key: null, captured: null, unclear: false, declined: false, next: "stop" };
}

const MAX_SAID = 320;
const MAX_CAPTURED = 2000;

/** Storage hygiene on the converser's turn, never a second reading: the
    words are the model's own output, markup is stripped, lengths are
    capped, and question_key must name a question on the remaining list —
    a question the flow does not owe can never be asked, and one already
    answered can never be re-asked. Nothing here reads the person's
    words. */
export function sanitizeTurn(
  raw: Record<string, unknown>,
  remainingKeys: string[],
  askedKey: string | null = null,
): VoiceTurn | null {
  const said = typeof raw.said_aloud === "string"
    ? raw.said_aloud.replace(/[<>`*_#]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_SAID)
    : "";
  const qk = typeof raw.question_key === "string" && remainingKeys.includes(raw.question_key)
    ? raw.question_key
    : null;
  const captured = typeof raw.captured === "string" && raw.captured.trim()
    ? raw.captured.replace(/[<>`*_#]/g, "").trim().slice(0, MAX_CAPTURED)
    : null;
  /* captured_key names the question the capture belongs to. It must be
     a key the flow owes (or the one just asked, or a phase key); a
     capture for anything else is not stored. When the model leaves it
     out, the capture belongs to the question her words just answered. */
  const rawCapKey = typeof raw.captured_key === "string" ? raw.captured_key : null;
  const capKeyAllowed =
    rawCapKey !== null
      && (remainingKeys.includes(rawCapKey) || rawCapKey === askedKey || VOICE_PHASE_KEYS.includes(rawCapKey as never));
  const captured_key = captured === null
    ? null
    : capKeyAllowed
      ? rawCapKey
      : askedKey && (remainingKeys.includes(askedKey) || VOICE_PHASE_KEYS.includes(askedKey as never))
        ? askedKey
        : null;
  const next =
    raw.next === "ask" || raw.next === "retry" || raw.next === "move_on" || raw.next === "close" || raw.next === "stop"
      ? raw.next
      : null;
  /* Off-spec replies (no next, or a close with nothing said) are a
     failure, not a turn: the caller stops honestly rather than guess. */
  if (!next) return null;
  if (next === "close" && !said) return null;
  return {
    said_aloud: said,
    question_key: qk,
    captured_key,
    captured,
    unclear: raw.unclear === true,
    declined: raw.declined === true,
    next,
  };
}

export const VOICE_ROUND_MODULE = "voiceRound";
