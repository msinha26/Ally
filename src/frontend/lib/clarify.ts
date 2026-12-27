/* ===========================================================================
   The onboarding clarifier: the AI review of a free-text answer.

   PM rule 2026-12-04 ("REMOVE DETERMINISTIC LAYER DURING ONBOARDING. NO
   DETERMINISTIC RULES SHOULD BE FLLOWED IN ANALYSING CUSTOMER INPUT. NO
   DETERMINISTIC RULE SHOYLD BE FOLLOWED IN SUGGESTING NEXT OR LATER
   QUESTIONS"): the deterministic layer is RETIRED. The keyword extractors
   (extractFields and every *In map that fed it), the coverage rule
   (lib/coverage.ts, retired to a throwing tombstone with this change) and the deterministic gates
   on the model's output (followUpAskable, reAsksAnswered, the own-words
   support checks, the coverage grounding of skips) are gone. The Mistral
   call in app/api/clarify/route.ts is the ONLY reader of a free-text
   answer and the ONLY suggester of follow-up questions and skips.

   What survives in this module is STORAGE HYGIENE, not analysis and not
   suggestion:

   - sanitizeExtracted: the model's JSON reduced to what Ally can store.
     A structured pick must be a value from the same option list the UI
     shows (the strict schema already promises this; this is the belt
     under it), free text is capped and stripped of markup or injection
     shapes, and a field the person already answered is never
     overwritten. No rule reads the person's words to judge the model's
     claim any more - the model's reading stands.
   - validSkips: the model's skip suggestions reduced to what the flow
     can honor - keys that really are in the upcoming list, never a
     mandatory question, never a duplicate. No deterministic coverage
     check grounds or vetoes a skip.
   - notedLines: what the review pinned, as one-line notices.
   - knownAreaNames: the active city's runtime area names, for the
     schema's enum and the sanitizer's list.

   When the review call cannot answer - no MISTRAL_API_KEY, a timeout, a
   refusal, an off-spec reply - NOTHING is pinned, NO follow-up surfaces
   and NO question is skipped: the answer is stored exactly as written
   and the wired questions carry the flow. There is no deterministic
   stand-in, per the same rule that retired the deterministic follow-up
   earlier the same day.
   =========================================================================== */

import { ABOUT_YOU_ORDER, LANGUAGES, possessiveOther, LOOKING_FOR_THEMES, MULTI_SEP, PERSONALITY_TYPES, chipsOf, joinedMulti, placeAnswer, type Answers } from "./onboarding.ts";
import { correctSpelling } from "./spelling.ts";
import * as areas from "./areas.ts";

/* ------------------------------------------------------- the area list --- */

/** Areas Ally stores, minus duplicates by name. The clarify route warms
    areas.getAreas() before reading any answer, so this is the ACTIVE
    city's runtime list (PM rule 2026-12-03: "I am entering real customer
    data. There is no test data."). */
export function knownAreaNames(): string[] {
  const out: string[] = [];
  for (const a of areas.areasSnapshot()) {
    if (!out.some((n) => n.toLowerCase() === a.name.toLowerCase())) out.push(a.name);
  }
  return out;
}

/* ------------------------------------------------------------ the result --- */

export interface FollowUp {
  /** "model": only the AI review ever writes a follow-up now. */
  gap: string;
  /** The deep-dive question, in Ally's voice, about the gap only. */
  prompt: string;
  /** One line under it: why Ally is asking. */
  help: string;
  /** The person's own earlier words this question builds on, verified
      against what is actually stored (groundFollowUp). Null when the
      question refers back to nothing. Shown above the question so it
      never refers to something the person cannot see. */
  context?: string | null;
}

/* ------------------------------------------------- grounding a follow-up --- */

/* PM report 2026-12-07 (screenshot): the follow-up "Any other areas you're
   considering?" was shown to someone who had never named an area and was
   never asked for one - home_area is not asked at all of a person who
   already has a place. Verbatim: "User hasn't specified any area in the
   destination city. User wasn't even asked to provide areas she is
   considering. The attached question hence cant be shown if user has
   provided no area information. Also some context must be provided in the
   question - As per your earlier response you are looking to settle in
   {list of areas}."

   The word "other" ASSERTS she had named areas. She had not. That is an
   unsourced statement about the person, and constitution rule 1 is
   absolute: nothing is stated without a source. So a follow-up now has to
   show its source, and the app checks it.

   On PM rule 2026-12-04 ("NO DETERMINISTIC RULE SHOULD BE FOLLOWED IN
   SUGGESTING NEXT OR LATER QUESTIONS"): this does not suggest, rank,
   rewrite or topic-judge anything. It never reads the person's answer to
   decide what to ask. It asks one question of the MODEL'S OWN OUTPUT -
   can this claim be traced to something the person actually said? - which
   is constitution rule 2, the answer checker, applied to a generated
   question. A follow-up that cannot show its source is dropped; nothing
   deterministic is put in its place. */

/** Words that make a question refer BACK to something already said. A
    question using one of these without grounds is claiming a history the
    person does not have. */
const BACK_REFERENCE = /\b(other|others|else|besides|additional|more|apart from|aside from|rest of)\b/i;

/** Loose match: the same words, ignoring case, spacing and punctuation.
    The model is told to copy verbatim; this forgives only formatting, so
    a paraphrase or an invention still fails. */
function normalise(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Verify a model-written follow-up against what the person actually said.
 *
 * Returns the follow-up with its verified context, or null when it may not
 * be shown:
 *   - a grounds item that appears nowhere in the person's words (invented)
 *   - no grounds at all, but the question refers back as though there were
 *
 * `said` is everything the person has told Ally, including this answer.
 */
export function groundFollowUp(
  text: string,
  grounds: readonly string[],
  said: readonly string[],
): FollowUp | null {
  if (!text.trim()) return null;

  const haystack = normalise(said.join(" | "));
  const cleaned = grounds
    .map((g) => String(g).replace(/[<>`*_]/g, "").replace(/\s+/g, " ").trim())
    .filter((g) => g.length > 0 && g.length <= 80)
    .slice(0, 8);

  /* An invented ground is the worse failure: the question would quote the
     person saying something they never said. Drop the whole follow-up. */
  for (const g of cleaned) {
    const n = normalise(g);
    if (!n || !haystack.includes(n)) return null;
  }

  if (cleaned.length === 0) {
    /* No source, so the question may not imply one. */
    if (BACK_REFERENCE.test(text)) return null;
    return { gap: "model", prompt: text, help: FOLLOW_UP_HELP, context: null };
  }

  return {
    gap: "model",
    prompt: text,
    help: FOLLOW_UP_HELP,
    context: `Earlier you told Ally: ${cleaned.join(", ")}.`,
  };
}

/* A follow-up may not be a wired question wearing a hat.

   PM report 2026-12-07, verbatim: "User had speciified that she prefers
   fresh fruit juice. Yet she was asked the attached question. SHE MUST
   NEVER HAVE BEEN ASKED ABOUT HOW SHE TAKES HER TEA OR COFFEE ONCE SHE
   HAS SPECIFIED THAT SHE IS A FRUIT JUICE PERSON". The screen was a
   "One more thing" card reading "How do you take your coffee or tea, if
   at all?" - which is the wired food_drink question, "Coffee or tea, and
   how do you take it?", reworded.

   Instruction 5 has forbidden this since v3 ("the follow-up may not
   repeat ... any earlier onboarding question ... Rephrasing counts").
   Nothing enforced it. A follow-up is for a gap the WIRED questions do
   not cover; one that restates a wired question either asks what she
   just answered or asks early what the flow asks anyway.

   This compares the model's sentence with Ally's own question strings.
   It never reads her answer, so PM rule 2026-12-04 is untouched. */

/** Content words, so wording differences do not hide a duplicate. */
const STOPWORDS = new Set([
  "a","about","all","and","any","are","as","at","be","can","do","does","for",
  "from","how","if","in","is","it","like","me","much","of","on","or","our",
  "please","so","tell","that","the","their","them","there","these","they",
  "this","to","us","we","what","when","where","which","who","will","with",
  "would","you","your","yours","i","my",
]);

function contentWords(s: string): Set<string> {
  return new Set(
    s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
      .filter((w) => w.length > 1 && !STOPWORDS.has(w)),
  );
}

/**
 * True when `text` is substantially the same question as one of `questions`.
 *
 * Two ways to be the same question, both measured against the live model:
 *
 *   REWORDED - Jaccard over content words >= 0.6. "How do you take your
 *   coffee or tea, if at all?" against "Coffee or tea, and how do you
 *   take it?" scores 0.8.
 *
 *   SHORTENED - every content word of the follow-up is in the question.
 *   "Which languages do you speak?" against "Which languages do you
 *   speak? Pick all that fit." scores only 0.5 on Jaccard, because the
 *   question carries "pick" and "fit" that the follow-up drops - but it
 *   is word-for-word the same question with the instruction trimmed off.
 *   Containment catches it; Jaccard never would.
 *
 * Both need two shared content words, which keeps a one-word accident
 * from discarding a good question: "Whereabouts is that? An area name is
 * plenty." shares only "name" with "What is your name?" and survives.
 * Containment is checked one way round only - follow-up inside question.
 * The reverse would make any long follow-up swallow a short question.
 */
export function duplicatesWiredQuestion(text: string, questions: readonly string[]): boolean {
  const a = contentWords(text);
  if (a.size < 2) return false;
  for (const q of questions) {
    const b = contentWords(q);
    if (b.size === 0) continue;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    if (shared < 2) continue;
    if (shared === a.size) return true;                              // shortened
    if (shared / (a.size + b.size - shared) >= 0.6) return true;     // reworded
  }
  return false;
}

/** The one line under every follow-up. */
export const FOLLOW_UP_HELP =
  "From what you wrote \u2014 one detail Ally couldn't quite make out.";

/** What the clarify API route returns. */
export interface ClarifyResult {
  /** The AI review's follow-up question, or null. Null also when the
      call could not answer - there is no deterministic stand-in. */
  followUp: FollowUp | null;
  /** Fields to fill, already validated against the stored option lists
      and already joined with MULTI_SEP. Empty is a fine answer. */
  extracted: Partial<Answers>;
  /** "mistral" when the live review answered, "none" when it could not
      (no key, a timeout, a refusal) - there is no "rules" source. */
  source: "mistral" | "none";
  /** True only when the answer signalled real distress (PRD 8.6). */
  distress?: boolean;
  /** How well the answer answered the question. Null when the call could
      not answer.

      PM report 2026-12-07, verbatim: "The answer user provided didn't
      actually answer the qustion. Yet when save was pressed, the answer
      was saved and user was able to navigate to next screen. Ideally,
      system must prompt the user on the same screen to provide a valid
      ad clear response that answers the question."

      The verdict existed since v17 but never left the server: it only
      stopped fields being PINNED. Whether the person could ADVANCE hung
      entirely on the model having written a follow-up, so a vague answer
      with no follow-up walked straight through - and a follow-up REPLY
      was never checked at all, because a follow-up may not chain a
      second one. Now the verdict reaches the page and the page holds
      the screen. */
  verdict?: "complete" | "partial" | "vague" | "silent" | null;
  /** Wired questions to skip because the review said they are already
      answered. Keys only, structurally validated by validSkips. */
  skip?: string[];
}

/** A wired question the review may be asked to screen, reduced to what
    the flow's skip validation needs. */
export interface UpcomingQuestion {
  key: string;
  prompt: string;
  mandatory: boolean;
}

/* ------------------------------------------- model output, made safe to store --- */

/** The stored eating labels, one canonical spelling - what the model's
    array items are matched against. */
const EATING_ALLOWED = [
  "Veg only", "Eggitarian", "Chicken and fish, no red meat", "Non-veg, red meat too",
  "Coffee lover", "Tea lover", "Green tea", "Black coffee",
  "North Indian", "South Indian", "American", "Mexican", "Thai", "Continental", "Jain food",
];

/** The whole-person labels a model may name, exactly as the questions
    store them. Anything else is dropped, never "corrected" into a near
    match. */
/** The anchor_goes_out chips that mean there is no single place to travel
 *  to. onboarding.noFixedPlace is the reader; this is the pin-side guard,
 *  and it holds only the NEUTRAL wordings, which are the ones the schema
 *  offers. "No fixed place I travel to" is the freelancer's case (PM
 *  2026-12-20: "frelancer may r may not work from office") and removes the
 *  address question just as working from home does, so it is grounded the
 *  same way. */
const NO_PLACE_PINS: ReadonlySet<string> = new Set([
  "I work or study from home", "No fixed place I travel to",
  /* "I am looking to find a job here" (PM 2026-12-21). It removes the
     address question like the others, so it is grounded like the others. */
  "I don't have one here yet",
]);

const MARITAL_ALLOWED = chipsOf("marital_status");
/* Every chip the gender screen offers. It held three of the four until
   2026-12-10, so "Other" was dropped on arrival and never preselected. */
const GENDER_ALLOWED = chipsOf("gender");

/** The model's raw JSON, reduced to what Ally can actually store. THE
    RULE (PM 2026-12-04): the model's reading is the reading - no
    deterministic pass checks it against the person's words. What remains
    is shape hygiene: every structured value must be one Ally stores (an
    area of the active city, a preference, a language, a stored label),
    free text is capped and stripped of markup or prompt-injection shapes,
    and a field the person already answered is never overwritten. An
    empty object is a perfectly good result. */
/** The model's verdict on the answer it just read, or null when the reply
    predates the field (v17). */
export function verdictOf(raw: unknown): "complete" | "partial" | "vague" | "silent" | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = (raw as Record<string, unknown>).verdict;
  return v === "complete" || v === "partial" || v === "vague" || v === "silent" ? v : null;
}

/** Normalised for a containment check: case, punctuation and runs of
 *  space are not what makes a quote real. */
const flat = (t: string) =>
  t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Does the answer actually CONTAIN the words the model is citing?
 *
 *  This is verification, not interpretation. It reads no meaning out of
 *  the sentence and applies no keyword rule (PM 2026-12-04: "REMOVE ALL
 *  DETERMINISTIC RULE IN ANALYSING USER INPUT"); it only checks that a
 *  quote the model offered as the person's own words is in fact there -
 *  the same discipline as a fetched source for a stated fact
 *  (constitution 1). */
function quoted(grounds: unknown, answerText: string): boolean {
  if (!answerText.trim()) return false;
  const hay = flat(answerText);
  const list = Array.isArray(grounds) ? grounds : typeof grounds === "string" ? [grounds] : [];
  return list.some((g) => {
    const needle = flat(String(g));
    return needle.length >= 3 && hay.includes(needle);
  });
}

export function sanitizeExtracted(
  raw: unknown,
  answers: Answers,
  /** The answer being read. When given, a claim about what the person
   *  DOES must be grounded in it. Omitted by callers testing storage
   *  hygiene alone. */
  answerText = "",
): Partial<Answers> {
  const out: Partial<Answers> = {};
  if (typeof raw !== "object" || raw === null) return out;
  /* A non-answer is NEVER stored as the person's answer (v17).
     The live model read "its ok fine" for "How do you usually spend a
     weekend?" and returned it as the weekends VALUE, so the profile then
     said her weekends were "its ok fine" - worse than having asked
     nothing. The prompt now also forbids it, but the prompt is a request
     and this is the guarantee: on a vague or silent verdict NOTHING is
     pinned, whatever the model put in the fields. */
  const verdict = verdictOf(raw);
  if (verdict === "vague" || verdict === "silent") return out;
  const r = raw as Record<string, unknown>;

  const pick = (key: string, allowed: string[]): string[] => {
    const v = r[key];
    if (!Array.isArray(v)) return [];
    return allowed.filter((a) => v.includes(a));
  };
  /* A question whose chips are STARTING POINTS, not a contract, keeps what
     the person typed even when it is not on the list (PM rule, commit
     13bf0de: "anything typed joins the selection verbatim"). `pick` alone
     dropped it: asked to read "I love Punjabi food" it returned nothing,
     because "Punjabi" is not one of the fifteen chips - so the eating
     screen came back with NOTHING preselected and the person had to say it
     again (PM report 2026-12-07). List members first, in the list's own
     order, then anything else the model returned, cleaned. */
  const pickOpen = (key: string, allowed: string[], cap = 40): string[] => {
    const v = r[key];
    if (!Array.isArray(v)) return [];
    const onList = allowed.filter((a) => v.includes(a));
    const seen = new Set(onList.map((a) => a.toLowerCase()));
    const custom: string[] = [];
    for (const raw of v) {
      const t = clean(raw, cap);
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      custom.push(t);
    }
    return [...onList, ...custom].slice(0, 12);
  };
  /* Ally's OWN marker for a starter the person let time out (PM rule
     2026-12-13: after ten silent seconds "no response" is typed into the
     answer). It is in the text, so the review can see it and read the
     rest honestly - but it is not something the person SAID, and a field
     holding it would put "no response" on their profile. Recognising a
     string Ally itself wrote is not a deterministic reading of their
     words (PM rule 2026-12-04); the prompt carries the same rule, and
     this is the floor under it. */
  const NO_RESPONSE = "no response";
  const clean = (v: unknown, cap: number): string => {
    if (typeof v !== "string") return "";
    const whole = v.replace(/[<>`*_]/g, "").replace(/\s+/g, " ").trim();
    /* PM report 2026-12-27: a chip read "Connect me with relevant people
       who can" and stopped. She had written "...who can help me in my
       career", and this cut it at exactly 40 characters - mid-phrase, on
       a dangling preposition, with the cut's trailing space kept because
       the trim happened BEFORE the slice.
       A cut falls back to the last whole word now, and is trimmed AFTER
       cutting. Her words are the answer (constitution: Ally keeps your
       words), so if one must be shortened it ends on a word. */
    let out = whole;
    if (out.length > cap) {
      const hard = out.slice(0, cap);
      const lastSpace = hard.lastIndexOf(" ");
      /* Only fall back to the word boundary when one exists and leaves a
         usable phrase - a single very long word is still cut hard. */
      out = (lastSpace > cap * 0.5 ? hard.slice(0, lastSpace) : hard).trim();
    }
    return out.toLowerCase() === NO_RESPONSE ? "" : out;
  };

  if (!answers.home_area) {
    const picked = pick("home_area", knownAreaNames());
    if (picked.length > 0) out.home_area = joinedMulti(picked);
  }
  if (!answers.food_veg) {
    /* allowCustom: the chips are starting points, so "Punjabi" is kept. */
    const eating = pickOpen("food_veg", EATING_ALLOWED);
    if (eating.length > 0) out.food_veg = joinedMulti(eating);
  }
  if (!answers.languages) {
    /* pickOpen, not pick (PM report 2026-12-14). She said "Hindi,
       Rajasthani, Tulu and English" and her profile came back "You speak
       English and Hindi": the closed-set match kept the two chips and
       threw the other two away. The screen itself says "type anything
       else you speak - Ally keeps your words", so the chips were never
       the whole set - and a language someone speaks is not Ally's to
       drop because it is not on a list of twelve. */
    const langs = pickOpen("languages", LANGUAGES);
    if (langs.length > 0) out.languages = joinedMulti(langs);
  }
  if (!answers.food_drink) {
    const drink = clean(r.food_drink, 120);
    if (drink) out.food_drink = drink;
  }
  /* Free-text fields: kept as plain sentences in the person's own words,
     capped. No support test runs against the answer text any more - the
     model read the answer, its reading stands. */
  const freeTextFields: [keyof Answers, number][] = [
    ["profession", 120], ["passion", 160], ["native_place_likes", 160],
    ["weekends", 160], ["hopes", 200],
  ];
  for (const [field, cap] of freeTextFields) {
    if (answers[field]) continue;
    const claim = clean(r[field as string], cap);
    if (claim) out[field] = claim;
  }
  /* The ten fields added 2026-12-10 (PM: "pre-select every answer that the
     user has already given"). Each single-choice value is checked against
     the chips the screen itself offers - chipsOf, the same list the schema
     was built from - so a value outside the closed set is dropped, never
     guessed, and the two lists cannot drift apart. */
  /* The chip a value MEANS, matched tolerantly. PM report 2026-12-14:
     she answered "yes preferably women" and the chip reads "Yes,
     preferably women" - an exact match dropped it, and open_to_meet was
     lost from her profile. The model is asked for the exact label and
     mostly gives it; when it echoes her words instead, case and
     punctuation are not a reason to throw the answer away. Still a CLOSED
     set: anything that does not reduce to one of the screen's own chips
     is dropped, never guessed. */
  const chipKey = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const asChip = (v: unknown, allowed: string[], within = false): string | null => {
    if (typeof v !== "string") return null;
    const want = chipKey(v);
    const exact = allowed.find((a) => chipKey(a) === want);
    if (exact || !within) return exact ?? null;
    /* `within` is for the fields where the model answers in a SENTENCE -
       "i am a homemaker" for a question worded "For work, I ...". The
       chip has to appear as whole words, so "homemaker" matches and a
       chip that merely shares a fragment does not. Only used where the
       alternative is losing the answer outright. */
    return allowed.find((a) => new RegExp(`(^| )${chipKey(a)}( |$)`).test(want)) ?? null;
  };

  const CHOICE_KEYS = [
    "is_new", "has_place", "stay_length", "anchor_nearer",
    "open_to_meet", "checkin_ok", "helper_role",
  ] as const;
  for (const key of CHOICE_KEYS) {
    if (answers[key]) continue;
    const chip = asChip(r[key], chipsOf(key));
    if (chip) out[key] = chip;
  }
  /* A GENDER PREFERENCE IS NEVER INFERRED.
     PM report 2026-12-14: she answered "yes, someone who is mature
     enough and can guide me through interview process" and her profile
     read "You're open to finding company for everyday things,
     PREFERABLY WOMEN." She had said nothing of the kind.

     The chips force the choice - "Yes, preferably women / men / both /
     Not right now" - so a model that reads a plain yes still has to
     pick one of them, and picked a gender. Gender is the one attribute
     Ally may never infer (constitution 3), and this inferred it about
     the people she wants to meet.

     So the YES is kept and the gender is dropped unless she named one.
     Checking that the word is in her own answer is verification, not a
     reading of what she meant - the same discipline occupation_grounds
     uses. */
  const wanted = out.open_to_meet;
  /* Only when the answer is here to check against: a caller testing
     storage hygiene alone passes none, and the chip list is what it is
     judging. Same rule as occupation_grounds. */
  if (answerText.trim() && wanted && /\b(women|men)\b/i.test(wanted)) {
    const saidGender = /\b(women|woman|men|man|female|male|girls?|boys?|ladies)\b/i
      .test(answerText);
    if (!saidGender) out.open_to_meet = "Yes, open to both";
  }
  if (!answers.occupation) {
    /* Tolerant, and it also accepts a bare string: the schema asks for an
       array, and a model that answers "Homemaker" to "For work, I ... i am
       a homemaker" should not lose her the answer over a pair of brackets. */
    const raw = r.occupation;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    const jobs = list
      .map((x) => asChip(x, chipsOf("occupation"), true))
      .filter((x): x is string => x !== null);
    /* GROUNDED OR NOT PINNED. PM report 2026-12-14: "IF USER DID NOT
       MENTION IN 'TELL ME ABOUT YOURSELF' THAT HE IS STUDENT, DO NOT
       SHOW STUDENT HERE." He was preparing for UPSC and attends no
       college - the model inferred Student, and the notice told him he
       was one. What a person DOES is read back to them and decides
       which questions they are asked next, so an inference here is
       expensive. The model must cite the words; the quote must be in
       the answer. */
    const grounded = answerText.trim() === "" || quoted(r.occupation_grounds, answerText);
    if (jobs.length > 0 && grounded) out.occupation = joinedMulti([...new Set(jobs)]);
  }
  /* The office or college, and the spend ceiling: their own words and their
     own number. The store already strips spend_max to digits. */
  if (!answers.anchor_address) {
    const addr = clean(r.anchor_address, 200);
    if (addr) out.anchor_address = addr;
  }
  /* WHETHER THEY GO OUT TO IT AT ALL (PM 2026-12-20). "I am doing home
     schooling" said it in Tell Me About Yourself and the next screen
     still demanded a college address in Mahe.

     GROUNDED, the same discipline occupation uses and for the same
     reason: a from-home pin REMOVES a mandatory question, so the model
     must cite the words and the quote must appear in the answer. An
     inferred "works from home" would quietly drop the office address
     off a commuter's profile. A goes-out pin needs no quote - it leaves
     the flow exactly as it was. */
  if (!answers.anchor_goes_out) {
    const chip = asChip(r.anchor_goes_out, chipsOf("anchor_goes_out"));
    const fromHome = chip !== null && NO_PLACE_PINS.has(chip);
    if (chip && (!fromHome || answerText.trim() === "" || quoted(r.anchor_goes_out_grounds, answerText)))
      out.anchor_goes_out = chip;
  }
  if (!answers.spend_max) {
    const digits = (typeof r.spend_max === "string" ? r.spend_max : "").replace(/[^0-9]/g, "");
    if (digits) out.spend_max = digits;
  }
  /* The place-shaped answers. Their screens are two dropdowns that hydrate
     by parsing "City, State", so a free-text pin ("Kollam in Kerala") left
     them with nothing to select - the PM's 2026-12-10 report. placeAnswer
     matches the app's own state and city lists and returns that one shape,
     or "" when it cannot tell, which is dropped rather than guessed. */
  for (const key of ["native_place", "moved_from"] as const) {
    if (answers[key]) continue;
    const said = typeof r[key] === "string" ? (r[key] as string) : "";
    const place = placeAnswer(said);
    if (place) out[key] = place;
  }
  if (!answers.marital_status && typeof r.marital_status === "string") {
    if (MARITAL_ALLOWED.includes(r.marital_status)) out.marital_status = r.marital_status;
  }
  if (!answers.gender && typeof r.gender === "string") {
    if (GENDER_ALLOWED.includes(r.gender)) out.gender = r.gender;
  }


  /* The fields added 2026-12-07, so an answer already given is never asked
     for again (PM: "Other details that user provided must be captured...
     weekend, weekday, evening, why am i shifting, who am in moving in with,
     food I like, what I strictly dislike, with people I am, open to meeting
     people"). NO consent is among them - open_to_meet, checkin_ok and
     helper_role stay user-answered, because rule 5 wants an explicit yes
     and no reading of free text can supply one. */
  if (!answers.weekdays) {
    const v = clean(r.weekdays, 240);
    if (v) out.weekdays = v;
  }
  if (!answers.free_time) {
    const v = clean(r.free_time, 240);
    if (v) out.free_time = v;
  }
  if (!answers.moved_reason) {
    /* PM rule 2026-12-09, verbatim: "user had answered tis question too
       in \"tell me about yourself\". The answer MUST be preselected".

       The preselect chain itself has been in place since 2026-12-08
       (preselect.test.ts): the review pins the CODE, storedAsOption
       maps the code to its chip, the screen lights the chip. The gap
       this closes is the review's FORM: the prompt asks for the code,
       and the model sometimes answers with the chip's whole sentence
       ("I moved for my spouse's job" instead of "transfer"), which the
       old code silently dropped - and a dropped pin preselects
       NOTHING, so a person who said why she moved in Tell Me About
       Yourself was asked to pick it again. Both forms are accepted
       now, translated through a CLOSED set the app itself defines
       (the same closed-set match as storedAsOption, on the model's
       structured output - never a read of her free text, PM rule
       2026-12-04). Anything outside the closed set is still dropped,
       never guessed. */
    const v = typeof r.moved_reason === "string" ? r.moved_reason.trim() : "";
    const code = MOVED_REASON_CODE[v];
    if (code) out.moved_reason = code;
  }
  if (!answers.open_to_meet_note) {
    const v = clean(r.open_to_meet_note, 120);
    if (v) out.open_to_meet_note = v;
  }
  if (!answers.marital_note) {
    const v = clean(r.marital_note, 80);
    if (v) out.marital_note = v;
  }
  if (!answers.interest_places) {
    const raw = r.interest_places;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    const tags = list
      .map((x) => String(x).trim().toLowerCase())
      .filter((x) => INTEREST_TAGS.includes(x));
    if (tags.length > 0) out.interest_places = joinedMulti([...new Set(tags)]);
  }
  if (!answers.household_needs) {
    /* A closed set, so the same chip discipline as every other list. */
    const raw = r.household_needs;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    const tags = list
      .map((x) => String(x).trim().toLowerCase())
      .filter((x) => ["pet", "older_adults", "children"].includes(x));
    if (tags.length > 0) out.household_needs = joinedMulti([...new Set(tags)]);
  }
  if (!answers.moved_for_who) {
    /* Their own words for the person who moved - "my parents", "my
       fiance" - so the question that follows can name them (PM
       2026-12-14). */
    const v = clean(r.moved_for_who, 60);
    if (v) out.moved_for_who = v;
  }
  if (!answers.moved_with) {
    const v = clean(r.moved_with, 120);
    if (v) out.moved_with = v;
  }
  if (!answers.absolute_nos) {
    const nos = pickOpen("absolute_nos", [], 60);
    if (nos.length > 0) out.absolute_nos = joinedMulti(nos);
  }
  if (!answers.looking_for) {
    /* PM 2026-12-09, verbatim: "THIS ANSWER WAS ALREADY PROVIDED BY USER.
       IT SHOULD BE PRESELECTED IN THE SCREEN." The review is asked (v27)
       to echo the question's four theme sentences exactly when a stated
       need fits one; allowing them here aligns the model's echo with the
       chip so the screen shows it PRESELECTED, themes first, then her own
       words for needs that fit no theme. This joins on the MODEL's
       structured reading, the same closed-set match as the moved_reason
       codes - no free text is inspected here (PM rule 2026-12-04). */
    /* PM 2026-12-27: 80, not the default 40. The longest chip on this very
       question is 35 characters, so 40 left five characters of headroom for
       a person's own phrasing - "connect me with relevant people who can
       help me in my career" died at "who can". Matches meeting_people,
       the other question whose answers are phrases about people. */
    const want = pickOpen("looking_for", LOOKING_FOR_THEMES, 80);
    if (want.length > 0) out.looking_for = joinedMulti(want);
  }
  if (!answers.meeting_people) {
    /* pickOpen, not pick (PM report 2026-12-14). She wrote "a friendly
       person but an introvert too" and her profile said "quiet and
       thoughtful" - a chip she never chose, and her own sentence gone.
       The chips are starting points here as they are for food and
       languages; what she called herself is hers to keep. */
    const who = pickOpen("meeting_people", PERSONALITY_TYPES, 80);
    if (who.length > 0) out.meeting_people = joinedMulti(who);
  }

  return out;
}

/* --------------------------------------------- the review's skip suggestions --- */

/** The model's proposed skips, reduced to what the flow can honor: keys
    that really are in the upcoming list, never a mandatory question (the
    R-03 divergence is a PM decision, not the model's), never a
    duplicate. PM rule 2026-12-04: no deterministic coverage check
    grounds or vetoes a skip - the review's judgement is the judgement. */
/** Questions that hold a LIST, so naming one item never finishes them.
 *
 *  A PARTIAL answer pins what was said and the question comes back with
 *  those answers highlighted, so the person can add more - the PM's biryani
 *  rule (2026-12-04: "it can happen that the user likes biryani also, and
 *  chicken also, and Chinese also, and the user just typed one answer").
 *
 *  This is enforced in CODE because three successive prompt versions failed
 *  to enforce it: told "I love Punjabi food", the model kept naming food_veg
 *  in skip_questions, and the eating screen never came back. That is not a
 *  deterministic reading of the person's words - no answer is inspected
 *  here. It is a property of the QUESTION, exactly like the mandatory check
 *  on the line above it, and it belongs in the same place. */
export const LIST_QUESTIONS: readonly string[] = [
  "food_veg", "food_drink", "looking_for", "languages", "meeting_people", "absolute_nos",
];
/* PM 2026-12-20 adds food_drink, and names drinks in the rule itself:
   "FOOD, DRINKS, OR LANGUAGE ETC WHERE USER CAN HAVE MULTIPLE ANSWERS AND
   HE MAY HAVE JUST ANSWERED IN FEW WORDS IN TELL ME ABOUT YOURSELF."
   "To drink, I'm more of a chai person" is ONE drink, offered in one
   sentence of a seventeen-sentence round - the same shape as the biryani
   rule it sits beside. food_veg and languages were protected and this was
   not, so a brief mention skipped the drinks screen outright and there was
   nothing left for the pre-selection to show. */

/* The one documented case where the FIELD and the QUESTION have different
   names: the occupation question stores its detail in `profession`. The
   prompt's mapping table has said "profession -> occupation" since v19,
   and the model still names the field about a third of the time on a
   long answer - measured, not guessed:

     "Hi, I am Meera. My husband was transferred here so we shifted from
      Patna. I am a housewife, I enjoy cooking, and I love chhat and dosa."
     -> skip_questions: [... "profession", "passion", ...]

   `profession` is not a question key, so validSkips dropped it on the
   floor and the occupation question was asked of a woman who had just
   said she is a housewife (PM report 2026-12-07, the second time this
   exact screen has been reported). Translating the alias is not a
   deterministic reading of HER answer - it is reading the MODEL's output
   against a mapping the prompt already publishes. */
const SKIP_ALIASES: Readonly<Record<string, string>> = { profession: "occupation" };

export function validSkips(requested: unknown, upcoming: UpcomingQuestion[]): string[] {
  if (!Array.isArray(requested)) return [];
  const skippable = new Set(
    upcoming
      .filter((q) => !q.mandatory && !LIST_QUESTIONS.includes(q.key))
      .map((q) => q.key),
  );
  const named = [...new Set(requested)]
    .filter((k): k is string => typeof k === "string")
    .map((k) => SKIP_ALIASES[k] ?? k);
  return [...new Set(named)].filter((k) => skippable.has(k));
}

/* ------------------------------------------------------------ the notices --- */

/* PM request 2026-12-03: no "- noted, so the ... question is already
   answered" tails, no "- noted", no "private as always". Each line is just
   the plain fact, in the person's words. */
/* The drink labels that sit in the EATING question's option list (chips):
   they are what the person DRINKS, never eats. */
const DRINK_LABELS = ["Green tea", "Black coffee", "Coffee lover", "Tea lover"];

/** "a, b and c" - a list as a person would read it aloud. Joining a
    MULTI_SEP list with ", " left the last item hanging; joining it with
    nothing at all left the separator itself on screen ("hate rude people
    | hate spicy food"). */
function proseList(items: string[]): string {
  const xs = items.map((x) => x.trim()).filter(Boolean);
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** The person's own words, quoted.
 *
 *  PM 2026-12-07: the notice read "You're moving my kids and inlaws along
 *  with husband." and "What you're passionate about: I listen to music".
 *  Both are the person's FIRST-PERSON words dropped into a SECOND-PERSON
 *  sentence, so the pronouns fight. Ally may not rewrite what they said
 *  (their words stand), and it may not pretend they said "your kids". The
 *  way out is to quote: inside quotation marks "my kids" is correct, and
 *  it is visibly theirs rather than Ally's. */
function inTheirWords(s: string): string {
  return `\u201c${correctSpelling(s).replace(/[.\s]+$/, "")}\u201d`;
}

/** Occupation chips that are not a noun you can put "a" in front of. */
const NO_ARTICLE = new Set(["Currently not working", "Retired"]);

/** The move reason is stored as a CODE, never as the chip's sentence
    (the clarifier schema's union, one code per chip). "Why you're here: transfer."
    printed the code at the person (PM 2026-12-07). */
/* PM rule 2026-12-09: the review's answer for moved_reason, in EITHER
   form - the code or the chip sentence - to the code the store keeps.
   Closed set, defined by the app's own chips; anything else is absent
   and dropped, never guessed. */
/** The closed set of things-you-like tags (PM 2026-12-14). Kept beside
 *  the other closed sets, so the schema and the sanitizer cannot drift. */
const INTEREST_TAGS = [
  "art", "crafts", "dance", "music", "films", "reading",
  "yoga_meditation", "faith", "fitness", "swimming", "outdoors",
  "sports", "coffee_tea", "cooking",
];

const MOVED_REASON_CODE: Record<string, string> = {
  job: "job", transfer: "transfer", study: "study",
  staycation: "staycation", homemaker: "homemaker", other: "other",
  freelance: "freelance", medical: "medical", job_search: "job_search",
  "I moved for a job": "job",
  "I moved for a job, or my office moved me here": "job",
  /* PM 2026-12-21: moving TO LOOK for work is not moving for a job.
     There is no office to ask about, which is the whole difference. */
  "I moved to look for work": "job_search",
  "I moved to look for work or start something of my own": "job_search",
  "I'm freelancing or between jobs right now": "freelance",
  "I moved for medical treatment, mine or someone else's": "medical",
  "I moved for my spouse's job": "transfer",
  /* Anyone close who is not a spouse - a boyfriend, a parent, an uncle
     (PM 2026-12-14). moved_for_who names them. */
  close_other: "close_other",
  "I moved because someone close to me moved for work": "close_other",
  "I moved for my studies": "study",
  "I'm here on a staycation or travelling": "staycation",
  "I'm a homemaker, not working right now": "homemaker",
  "Something else": "other",
};

const MOVED_REASON_LINE: Record<string, string> = {
  job: "You moved here for work.",
  /* transfer is the SPOUSE'S-JOB code (widened 2026-12-10), so the line
     says that rather than "a transfer", which told her nothing she had
     said - her words were "my husband got a job here". */
  transfer: "You moved here for your spouse's job.",
  close_other: "You moved here because someone close to you moved for work.",
  study: "You moved here to study.",
  staycation: "You're here on a staycation or travelling.",
  freelance: "You're freelancing or between jobs right now.",
  medical: "You moved here for medical treatment.",
  homemaker: "You're a homemaker, not working right now.",
};

/** The four things the move-with question offers. Anything else is the
    person's own words and is quoted instead. */
const MOVED_WITH_LINE: Record<string, string> = {
  "On my own": "You're moving on your own.",
  "With family": "You're moving with family.",
  "With friends": "You're moving with friends.",
  "Family joining later": "Your family is joining you later.",
};

/** What the review pinned, in the person's words, for the "Ally noted"
    notice. "You're staying in Koramangala", one line.
 *
 *  PM 2026-12-07, on the live notice: every line is now a whole
 *  second-person sentence. Before, the notice mixed three framings -
 *  sentences ("You speak X"), bare labels ("What you eat: X") and, worst,
 *  a fragment with no frame at all ("housewife."). A stored CODE reached
 *  the screen ("Why you're here: transfer.") and so did a raw MULTI_SEP
 *  ("hate rude people | hate spicy food"). */
/* PM 2026-12-14: "Arrange sentences in summary in the order in which
   user answered."

   The notice was built in whatever order the code happened to check the
   fields, so she read her drink before her move, and what she likes
   about home after her hobbies. ABOUT_YOU_ORDER is the order the
   starters are offered in - which IS the order she answered in - so
   each line is tagged with the field it came from and sorted by it.
   Importing that list rather than restating it is the point: a starter
   reordered there reorders the notice with it, and cannot drift.

   Three fields have a line here but no starter of their own. Each is
   anchored to the starter it belongs beside, and the sort is stable, so
   a shared anchor keeps the order the code adds them in (the listed
   occupation before the free-text profession). */
const NOTICE_ANCHOR: Record<string, string> = {
  home_area: "housing",
  profession: "occupation",
  gender: "marital_status",
  /* The six chip answers the review may fill. They have no slot of their
     own in ABOUT_YOU_ORDER, so each is anchored beside the thing it is
     about: the housing ones with housing, the rest at the end. */
  has_place: "housing",
  is_new: "housing",
  stay_length: "housing",
  anchor_nearer: "housing",
  checkin_ok: "hopes",
  helper_role: "open_to_meet",
};

export function notedLines(extracted: Partial<Answers>): string[] {
  const out: Array<{ at: number; line: string }> = [];
  const add = (key: string, line: string) => {
    const anchor = NOTICE_ANCHOR[key] ?? key;
    const at = ABOUT_YOU_ORDER.indexOf(anchor);
    out.push({ at: at === -1 ? ABOUT_YOU_ORDER.length : at, line });
  };
  const list = (v: string) => proseList(v.split(MULTI_SEP));

  if (extracted.home_area) {
    const areas = extracted.home_area.split(MULTI_SEP).filter(Boolean);
    add("home_area", areas.length > 1
      ? `You're considering ${proseList(areas)}.`
      : `You're staying in ${areas[0]}.`);
  }
  /* PM report 2026-12-04: a DRINK label never says what the person EATS,
     so it is never listed as food; when only drink labels were pinned
     there is no eating line at all. */
  if (extracted.food_veg) {
    /* A drink is not something you EAT. The four chip labels were the
       only ones excluded, which was enough while food_veg held food
       alone; it also holds drinks the person names now (PM 2026-12-14),
       so anything that is ALSO in their drink answer is left for the
       drink line. A set operation between two stored answers, not a
       judgement about what the words mean. */
    const drinkText = (extracted.food_drink ?? "").toLowerCase();
    const drinks = new Set(
      [...DRINK_LABELS, ...(extracted.food_drink ?? "").split(MULTI_SEP)]
        .map((d) => d.trim().toLowerCase()).filter(Boolean),
    );
    /* PM 2026-12-14: her eating line ended "...chole bhature and MATCHA
       LOVER". Drinks belong on the eating screen (she picks them there),
       but matching the whole stored value missed it: she had written
       "matcha green tea person" under what she drinks, and the model
       pinned "Matcha lover" under what she eats - different strings,
       same drink. A shared significant word is enough to tell they are
       the same thing, and the drink line already says it properly. */
    const isDrink = (l: string) => {
      const v = l.trim().toLowerCase();
      if (drinks.has(v)) return true;
      return v.split(/[^a-z]+/).filter((w) => w.length >= 4)
        .some((w) => drinkText.includes(w));
    };
    const eaten = extracted.food_veg.split(MULTI_SEP).filter((l) => !isDrink(l));
    if (eaten.length > 0) add("food_veg", `You eat ${proseList(eaten)}.`);
  }
  if (extracted.food_drink) {
    const d = extracted.food_drink;
    /* A bare noun phrase ("filter coffee", "chai, no sugar") reads well
       in the frame and always did. A SENTENCE of hers does not: she
       wrote "health drink person. I drink carrot juice, amla juice
       etc." and the frame produced "To drink, you have health drink
       person. i drink carrot juice..." - ungrammatical, and it
       lower-cased her own "I". So the frame holds for a phrase, and
       anything carrying her own voice - a first-person pronoun, a
       sentence break, or simply too long to be a phrase - is quoted,
       the way every other free-text answer here is. */
    const herVoice = /\b(i|i'm|my|me)\b/i.test(d) || /[.!?]\s+\S/.test(d) || d.length > 45;
    add("food_drink", d === "None"
      ? "You don't drink coffee or tea."
      : herVoice
        ? `On what you drink, you said ${inTheirWords(d)}.`
        : `To drink, you have ${d.toLowerCase().replace(/\.$/, "")}.`);
  }
  if (extracted.languages) add("languages", `You speak ${list(extracted.languages)}.`);
  /* "Prefer not to say" is a choice, not a fact to read back. */
  if (extracted.marital_note)
    /* Her own words win over the chip: "single but committed" is not
       "single" (PM 2026-12-14). */
    add("marital_status", `On being single or married, you said ${inTheirWords(extracted.marital_note)}.`);
  else if (extracted.marital_status && extracted.marital_status !== "Prefer not to say")
    add("marital_status", `You're ${extracted.marital_status.toLowerCase()}.`);
  if (extracted.occupation) {
    const roles = extracted.occupation.split(MULTI_SEP).filter(Boolean)
      .map((r) => (NO_ARTICLE.has(r) ? r.toLowerCase() : `a ${r.toLowerCase()}`));
    if (roles.length > 0) add("occupation", `You're ${proseList(roles)}.`);
  }
  if (extracted.gender === "Woman" || extracted.gender === "Man")
    add("gender", `You'd like to be addressed as ${extracted.gender === "Woman" ? "a woman" : "a man"}.`);
  if (extracted.open_to_meet && extracted.open_to_meet !== "Not right now") {
    /* The chip says who, and the generic line threw that away - she
       answered "women preferably" and was read back a sentence that
       could have been anybody's (PM report 2026-12-14). */
    const who = /women/i.test(extracted.open_to_meet) ? ", preferably women"
      : /men/i.test(extracted.open_to_meet) ? ", preferably men" : "";
    /* What she ASKED FOR, when she asked for something: the chips only
       ever carried the yes (PM 2026-12-14). */
    add("open_to_meet", extracted.open_to_meet_note
      ? `On who you'd like to meet, you said ${inTheirWords(extracted.open_to_meet_note)}.`
      : `You're open to finding company for everyday things${who}.`);
  }
  if (extracted.moved_reason && !extracted.moved_for_who) {
    /* "other" says nothing worth reading back, so it says nothing.
       And when the person NAMED whoever moved, that line says the same
       thing better - "You moved for your boyfriend's work or studies"
       beats "someone close to you" - so only one of the two is read
       back (PM 2026-12-14). */
    const line = MOVED_REASON_LINE[extracted.moved_reason];
    if (line) add("moved_reason", line);
  }
  if (extracted.household_needs) {
    const LINE: Record<string, string> = {
      pet: "a pet", older_adults: "older family", children: "children",
    };
    const who = extracted.household_needs.split(MULTI_SEP).map((t) => LINE[t]).filter(Boolean);
    if (who.length > 0)
      add("moved_with", `Ally will keep ${proseList(who)} in mind when suggesting places.`);
  }
  if (extracted.moved_for_who)
    add("moved_reason", `You moved for ${possessiveOther(extracted.moved_for_who)} work or studies.`);
  if (extracted.moved_with) {
    add("moved_with", MOVED_WITH_LINE[extracted.moved_with]
      ?? `On who is coming with you, you said ${inTheirWords(extracted.moved_with)}.`);
  }
  if (extracted.profession)
    add("profession", `On what you do, you said ${inTheirWords(extracted.profession)}.`);
  if (extracted.native_place)
    add("native_place", `Your native place is ${correctSpelling(extracted.native_place)}.`);
  if (extracted.passion)
    add("passion", `On what you're passionate about, you said ${inTheirWords(extracted.passion)}.`);
  /* PM 2026-12-14: "ESNURE THAT EVERYTHING THAT THE USER SAID IN 'TELL ME
     ABOUT YOURSELF' IS CORRECTLY SUMMARISED IN THE SCREEN ATTACHED."

     Six answers were pinned and then never read back: what she likes
     about home, her weekdays, her weekends, a free evening, her
     personality and what she wants from Ally. A notice that shows nine
     of seventeen reads as though the rest went unheard. */
  if (extracted.native_place_likes)
    add("native_place_likes", `On what you like about home, you said ${inTheirWords(extracted.native_place_likes)}.`);
  if (extracted.weekdays)
    add("weekdays", `On your weekdays, you said ${inTheirWords(extracted.weekdays)}.`);
  if (extracted.weekends)
    add("weekends", `On your weekends, you said ${inTheirWords(extracted.weekends)}.`);
  if (extracted.free_time)
    add("free_time", `On a free evening, you said ${inTheirWords(extracted.free_time)}.`);
  if (extracted.meeting_people) {
    /* The personality chips are long self-descriptions; the notice shows
       the half before the dash, which is the label itself. */
    /* A CHIP reads as a label; HER OWN WORDS are quoted, the way every
       other free-text answer is. Lowercasing her sentence into the chip
       shape made "a friendly person but an introvert too" look like
       something Ally had picked for her (PM 2026-12-14). */
    const chips = new Set(chipsOf("meeting_people").map((c) => c.toLowerCase()));
    const labels = extracted.meeting_people.split(MULTI_SEP).filter(Boolean)
      .map((l) => {
        const v = l.trim();
        if (!chips.has(v.toLowerCase())) return inTheirWords(v);
        return v.split(" - ")[0]!.split(" - ")[0]!.trim().toLowerCase();
      });
    if (labels.length > 0)
      /* NO ARTICLE. Every one of the seven chips is either an adjective
         ("quiet and thoughtful", "slow to warm up") or already carries
         its own ("the planner") - so "a" produced "You'd describe
         yourself as A QUIET AND THOUGHTFUL." (PM 2026-12-14). Her own
         words land here too now, and they read the same way. */
      add("meeting_people", `You'd describe yourself as ${proseList(labels)}.`);
  }
  if (extracted.hopes)
    add("hopes", `On what you're hoping for, you said ${inTheirWords(extracted.hopes)}.`);
  if (extracted.absolute_nos) {
    const nos = extracted.absolute_nos.split(MULTI_SEP).filter(Boolean).map(inTheirWords);
    if (nos.length > 0) add("absolute_nos", `Ally will keep away from ${proseList(nos)}.`);
  }
  /* EVERY FIELD THE REVIEW CAN FILL IS READ BACK (PM 2026-12-21).

     Found by comparing two onboarding runs: one was asked "Have you found
     a long term place to stay in Bomdila yet?" and the other went straight
     to the areas question. The review had ANSWERED has_place from the free
     text in the second run - which it is allowed to do - and notedLines
     had no line for it, so the only mandatory question in the housing half
     disappeared with nothing on screen saying why.

     The six chip answers below could all be pinned silently. They are read
     back now like every other pinned field, so a wrong one can be seen and
     corrected on the question itself. */
  if (extracted.has_place)
    add("has_place", `On a long term place to stay, you said ${inTheirWords(extracted.has_place)}.`);
  if (extracted.is_new)
    add("is_new", `On being new to the city, you said ${inTheirWords(extracted.is_new)}.`);
  if (extracted.stay_length)
    add("stay_length", `On how long you're staying, you said ${inTheirWords(extracted.stay_length)}.`);
  if (extracted.anchor_nearer)
    add("anchor_nearer", `On staying near your office or college, you said ${inTheirWords(extracted.anchor_nearer)}.`);
  if (extracted.checkin_ok)
    add("checkin_ok", `On Ally checking in on you, you said ${inTheirWords(extracted.checkin_ok)}.`);
  if (extracted.helper_role)
    add("helper_role", `On helping other newcomers, you said ${inTheirWords(extracted.helper_role)}.`);

  /* Stable: two lines sharing an anchor keep the order they were added. */
  return out.map((o, i) => ({ ...o, i }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map((o) => o.line);
}

/** PM 2026-12-24: "User had answered these questions. User is still being
 *  asked." A resumed draft stores the position in the flow AS IT WAS when
 *  it was saved; the restored answers can make the flow shorter or reorder
 *  it (conditional questions come and go), so that stored position can
 *  land on a question the person already answered - the screenshots showed
 *  "question 10 of 25" and "question 10 of 26" for questions already given.
 *
 *  The render must never show a settled question: walk forward from the
 *  stored position to the first one still open. Two deliberate exceptions,
 *  matching advance(): list questions are re-shown so the person can ADD
 *  to them, and mandatory keys the review filled are shown once with the
 *  pinned value already selected. If everything is settled, the position
 *  is kept as-is (advancing to the review is a decision, not a render). */
export function firstOpenIndex(
  applicable: ReadonlyArray<{ key: string }>,
  from: number,
  answers: Record<string, string>,
  skipped: Record<string, boolean>,
  mustAsk: readonly string[] = [],
): number {
  if (applicable.length === 0) return Math.max(0, from);
  const settled = (x: { key: string }) =>
    (answers[x.key] !== undefined || skipped[x.key])
    && !mustAsk.includes(x.key)
    && !LIST_QUESTIONS.includes(x.key);
  const clamped = Math.max(0, Math.min(from, applicable.length - 1));
  if (!settled(applicable[clamped])) return clamped;
  const first = applicable.findIndex((x) => !settled(x));
  return first === -1 ? clamped : first;
}
