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
export function voiceRemainingQuestions(a: Answers): { key: string; prompt: string; options?: string[] }[] {
  const answered = new Set(Object.keys(a).filter((k) => (a[k] ?? "").trim() !== ""));
  const flow = applicableFor(a).filter((q) => !q.mandatory || !RECAP_KEYS.includes(q.key as never));
  /* The mandatory five are answered before the mic ever appears; the
     other mandatory questions (about_you, looking_for) ARE asked by
     voice, exactly like the typed flow asks them. */
  const out: { key: string; prompt: string; options?: string[] }[] = [];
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
    });
    if (key === "home_area") {
      /* The anchor branch exists only for someone still hunting: a
         person who HAS a place (has_place "Yes") has no anchor to
         bound. The converser asks the anchors only when the home_area
         answer does not name an area (PM 2026-12-08: the "not decided"
         branch); the model decides that from her words. */
      if (a.has_place !== "Yes") {
        for (const anchor of ANCHOR_QUESTIONS) out.push({ key: anchor.key, prompt: anchor.prompt });
      }
    }
  }
  return out;
}

/** One turn of the interview, the converser's per-turn JSON (the
    contract the prompt file defines). */
export interface VoiceTurn {
  said_aloud: string;
  question_key: string | null;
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
  return { said_aloud: "", question_key: null, captured: null, unclear: false, declined: false, next: "stop" };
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
    captured,
    unclear: raw.unclear === true,
    declined: raw.declined === true,
    next,
  };
}

/** The converser needs no placeholder of this kind; exported so the
    route can assert the catalogue import stays honest in tests. */
export const VOICE_ROUND_MODULE = "voiceRound";
