/* ===========================================================================
   The onboarding clarifier: a free-text answer that only half-says something.

   The coverage rule (coverage.ts) skips a question whose topic question 3
   already covered. That rule has a hole: "I'm staying at a PG, haven't picked
   the area yet" COVERS where-you-live, so the stay-area question is skipped —
   but no area was ever named, and the structured field Ally stores is left
   empty. The question is not asked twice, and the value is simply lost.

   This module closes that hole, in two halves:

   1. extractFields — free text mapped back to the STRUCTURED fields Ally
      stores (home_area, food_veg, food_drink, languages — and, since the
      2026-12-03 whole-person request, marital_status, occupation, gender,
      open_to_meet, moved_reason, profession, native_place, passion and
      absolute_nos, all by deterministic rules only). "I found a flat in
      Koramangala" becomes home_area = "Koramangala"; "I'm vegetarian, filter
      coffee" becomes food_veg = "Veg only", food_drink = "Filter coffee";
      "I'm married, I work as a product manager" becomes marital_status =
      "Married", profession = "I work as a product manager".
      It only fills fields the person has not already answered — a typed or
      picked answer always wins over a guess out of a paragraph.

   2. followUpFor — when a free-text answer covers a topic but leaves the
      structured part unpinned (a stay with no area, food with no veg stance,
      a drink with no "how you take it"), it returns ONE deep-dive question
      for exactly that gap. The page asks it right after the answer, before
      moving on; the reply goes through the same extraction. The PRD asks
      for this: "follow-up questions, if it didn't learn enough" (PRD 14.2,
      onboarding preferences). At most one follow-up per answer, and never a
      chain: a follow-up reply is not itself followed up. Skipping it is
      always allowed — a gap costs a missing optional field, never a wall.

   IN ITS OWN MODULE, with the same contract every AI stand-in in this repo
   carries: in the shipped product both halves are the Profile-builder call
   (docs/specs/ai-calls.md section 4) — the model reads the answer, names the
   gap, asks the follow-up and writes the structured fields. Here the model
   is REAL and OPTIONAL: when MISTRAL_API_KEY is set, the API route
   (app/api/clarify/route.ts) calls Mistral with a strict JSON schema and
   funnels the reply through sanitizeExtracted below; when it is not set, or
   the call fails, the deterministic pass answers instead. The bias, like
   coverage.ts, is towards NOT GUESSING: a field is filled only on an
   explicit, unambiguous match, and everything uncertain is asked.
   =========================================================================== */

import { ABOUT_YOU_SEEDS, LANGUAGES, MULTI_SEP, cityState, joinedMulti, MOVE_FROM_CITIES, type Answers } from "./onboarding.ts";
import { COVERS, coveredBy } from "./coverage.ts";
import { correctSpelling } from "./spelling.ts";
import * as areas from "./areas.ts";

/* ------------------------------------------------------- area extraction --- */

/** Areas Ally stores, minus the non-answer. */
/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the area names a free-text answer may pin are the ACTIVE
   city's RUNTIME areas, and nothing else. The static seed list (Bengaluru
   names) used to be unioned in, so a Mumbai answer could have pinned
   "Koramangala" - test data accepted as real. The callers warm the
   runtime list first (the clarify route and the complete route both call
   areas.getAreas()); an empty list pins nothing, honestly. */
export function knownAreaNames(): string[] {
  const out: string[] = [];
  for (const a of areas.areasSnapshot()) {
    if (!out.some((n) => n.toLowerCase() === a.name.toLowerCase())) out.push(a.name);
  }
  return out;
}

/** Every stored area name that appears in a piece of free text, in the
    catalogue's order (so a stored multi-select is stable), never twice. */
export function areasIn(text: string): string[] {
  return knownAreaNames().filter((area) =>
    new RegExp(`\\b${area.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)
  );
}

/** "My office is in Whitefield" → the area's name, validated against the
    city's own runtime list. A phrase naming no area the city has grounds
    nothing, and where they LIVE or what they work AS is not where their
    day happens. */
export function anchorIn(text: string): string | null {
  const m =
    text.match(/\bmy day\b[^.!?]{0,30}?\b(?:in|at|near)\s+([^.!?]{2,60})/i) ??
    text.match(/\bmy (?:office|college|campus|workplace) (?:is )?(?:in|at|near)\s+([^.!?]{2,60})/i) ??
    text.match(/\b(?:office|college|campus|workplace) (?:is )?(?:in|at|near)\s+([^.!?]{2,60})/i) ??
    text.match(/\bi (?:work|study) (?:at|in)\s+([^.!?]{2,60})/i);
  if (!m) return null;
  const said = m[1].replace(/\s+/g, " ").trim().replace(/[,.;].*$/, "").trim();
  if (!said) return null;
  const hit = areas.areasSnapshot().find((a) =>
    said.toLowerCase().includes(a.name.toLowerCase()),
  );
  return hit ? hit.name : null;
}

/* -------------------------------------------------- eating and drinking --- */

/** Keyword → the stored eating-preference label. Order matters only for
    legibility; every match is collected, so "eggs are fine but no meat"
    and "North Indian" both land. */
const EATING_MAP: [RegExp, string][] = [
  [/\bveg(an)?\s*only\b|\b(?:pure\s+)?vegetarian\b|\bvegan\b/i, "Veg only"],
  [/\begg(it)?[ai]tarian\b|\beggs? (are|is) (fine|ok)\b|\bi eat eggs\b/i, "Eggitarian"],
  [/\b(red meat|mutton|beef|pork)\b/i, "Non-veg, red meat too"],
  [/\b(chicken|fish|seafood|prawns?)\b|\bnon-?veg(etarian)?\b|\bi eat meat\b|\bmeat eater\b/i,
    "Chicken and fish, no red meat"],
  [/\bjain\b/i, "Jain food"],
  [/\bnorth indian\b/i, "North Indian"],
  [/\bsouth indian\b/i, "South Indian"],
];

/** Eating-preference labels found in free text, catalogue order, no repeats.
    "No red meat" must not also register as "chicken and fish" twice over —
    the map's labels are deduped, and a more specific answer ("red meat too")
    does not remove the plainer one: a person may well mean both, and the
    review screen lets them strike one out. */
/* The drink labels sit in the SAME option list — the eating question
    offers "Coffee lover" and "Tea lover" next to "Veg only" — so the
    coffee or tea the person already said is pre-selected on it too,
    not asked again (PM report 2026-12-03: "Why is coffee lover not
    selected although I mentioned earlier I love coffee? It is OK that
    we show this question because user may have just mentioned one item
    earlier not full"). An AFFIRMATION is required: "I don't drink
    coffee" names coffee but refuses it, and must pin nothing. Specific
    first, like DRINK_MAP: "green tea" and "black coffee" never also
    pin the plain lover labels. */
const EATING_DRINK_MAP: [RegExp, string][] = [
  [/green tea/i, "Green tea"],
  [/black coffee/i, "Black coffee"],
  [/coffee lover|coffee perso|love coffee|like coffee|drink coffee|am a coffee|'m a coffee/i, "Coffee lover"],
  [/tea lover|love tea|like tea|drink tea|am a tea|'m a tea/i, "Tea lover"],
];

export function eatingIn(text: string): string[] {
  /* The refusal is cut out BEFORE the affirmation patterns run:
     "I don't drink coffee" contains "drink coffee", and a refusal must
     pin nothing. */
  const affirmed = text.replace(
    /\bi don'?t drink (?:coffee|tea|chai)\b|\bno (?:coffee|tea|chai) for me\b/gi,
    "",
  );
  const hits = new Set([
    ...EATING_MAP.filter(([re]) => re.test(text)).map(([, label]) => label),
    ...EATING_DRINK_MAP.filter(([re]) => re.test(affirmed)).map(([, label]) => label),
  ]);
  return [...new Set([
    "Veg only", "Eggitarian", "Non-veg, red meat too", "Chicken and fish, no red meat",
    "Coffee lover", "Tea lover", "Green tea", "Black coffee",
    "Jain food", "North Indian", "South Indian",
  ])].filter((l) => hits.has(l));
}

/** Drink styles, specific first so "black coffee" is never just "coffee".
    The stored field is free text (the question is), so what is stored is
    the plain canonical phrase, capitalised as the labels on the chips are. */
const DRINK_MAP: [RegExp, string][] = [
  /* "None" first: "I don't drink coffee" contains the word coffee, and the
     specific patterns must not win over the refusal. */
  [/\bi don'?t drink (coffee|tea|chai)\b|\bno (coffee|tea|chai) for me\b|\bnone of (it|them)\b/i, "None"],
  [/black coffee/i, "Black coffee"],
  [/filter coffee/i, "Filter coffee"],
  [/green tea/i, "Green tea"],
  [/chai\b/i, "Chai"],
  [/(herbal|masala|ginger) tea/i, "Herbal tea"],
  [/espresso|cappuccino|latte/i, "Coffee"],
  [/\bcoffee\b/i, "Coffee"],
  [/\btea\b/i, "Tea"],
];

/* PM report 2026-12-04: "I had mentioned that I am tea person. Why is
   coffee question prompted?" — the live answer was "Coffee or tea: I am a
   tea person" and the deep-dive asked how she takes her COFFEE, because the
   text contains the bare word coffee (the question's own label, echoed back)
   and the map below returns the FIRST match, which is coffee. The pinned
   food_drink would have been "Coffee" too, on the same bug. Two fixes, both
   deterministic (the model path is capped the same way at the merge):
   1. A REFUSED drink is cut out of the text before anything matches, so a
      refusal pins nothing and never chooses the drink.
   2. The drink the person AFFIRMS ("tea person", "I love chai", "am a tea")
      beats a drink they merely name. Only when nothing is affirmed does the
      first bare word win, as before. */
const DRINK_REFUSED =
  /\b(?:don'?t|do not|never|hate|dislike|avoid)\s+(?:drink(?:ing)?\s+|having\s+|taking\s+|a\s+)?(coffee|tea|chai)\b/gi;
const DRINK_NOT_A = /\bnot (?:a |an )?(coffee|tea|chai)(?: person| lover)?\b/gi;
const NO_DRINK_FOR_ME = /\bno (coffee|tea|chai) (?:for me|thanks)\b/gi;
const DRINK_AFFIRMED: [RegExp, "coffee" | "tea"][] = [
  [/filter coffee|black coffee|cappuccino|latte|espresso|coffee perso|coffee lover|(?:love|like|drink|prefer|take|am|'m)\s*(?:a\s+)?coffee\b/i, "coffee"],
  [/green tea|masala tea|herbal tea|ginger tea|tea perso|tea lover|(?:love|like|drink|prefer|take|am|'m)\s*(?:a\s+)?tea\b|\bchai\b/i, "tea"],
];

export function drinkIn(text: string): string | null {
  /* 1. Cut the refusals out first: they pin nothing and choose nothing. */
  const refused = new Set<string>();
  const kept = text
    .replace(DRINK_REFUSED, (_m: string, d: string) => { refused.add(d.toLowerCase()); return ""; })
    .replace(DRINK_NOT_A, (_m: string, d: string) => { refused.add(d.toLowerCase()); return ""; })
    .replace(NO_DRINK_FOR_ME, (_m: string, d: string) => { refused.add(d.toLowerCase()); return ""; });

  /* 2. A specific style ("filter coffee", "green tea") is a real answer on
        its own, as before — unless its drink was refused. */
  /* Bare words ("Coffee", "Tea", "Chai") are NOT a style: the echoed
     question label "Coffee or tea:" must not win here. */
  const specific = DRINK_MAP.find(([re, label]) => {
    if (!re.test(kept)) return false;
    if (["None", "Coffee", "Tea", "Chai"].includes(label)) return false;
    const cls = /coffee/i.test(label) ? "coffee" : "tea";
    return !refused.has(cls);
  });
  if (specific) return specific[1];

  /* 3. The affirmed drink beats a merely named one. */
  const affirmed = DRINK_AFFIRMED
    .filter(([re]) => re.test(kept))
    .map(([, cls]) => cls)
    .filter((cls) => !refused.has(cls));
  if (affirmed.length === 1) {
    if (affirmed[0] === "coffee") return "Coffee";
    return /\bchai\b/i.test(kept) ? "Chai" : "Tea";
  }

  /* 4. Nothing affirmed: the first bare word on the refusal-stripped text,
        exactly the old rule. */
  for (const [re, label] of DRINK_MAP) if (re.test(kept)) return label;

  /* 5. Only a refusal was said: the person drinks none of it. */
  if (refused.size > 0) return "None";
  return null;
}

/* ------------------------------------------ who you are, in the same words --- */

/** The whole-person set (2026-12-03): the topics the question-3 chips now
    ask for by name, read out of free text by RULES only — the model path
    keeps to its own four fields and the page merges the two. Every value
    comes from the stored option lists verbatim; nothing is guessed, and
    anything the rules cannot pin is left for the wired question or the one
    deep-dive follow-up. */

const MARITAL_MAP: [RegExp, string][] = [
  /* "Not married" before "married": the bare word lives inside it. */
  [/\bnot (yet )?married\b|\bunmarried\b/i, "Single"],
  /* PM report 2026-12-04: "INCORRECT. --> \"You're single.\" // I had
     entered that I am married." Her answer was typed into the seeded control
     ("Single or married: I'm married") — the echoed question label contains
     the word "single", and the old map checked single BEFORE married, so
     the echo won and the pin (and the "Ally noted" line) said Single.
     MARRIED is now checked before any bare "single": "married" and
     "my wife/husband/spouse" always beat a single the person merely named. */
  [/\bmarried\b|\bmy (wife|husband|spouse)\b/i, "Married"],
  /* A bare "single" pins only as a marital status: "I'm single", "still
     single", or clause-final. As a modifier of a following noun ("a single
     room", "single parent") it is NEVER a status, so it pins nothing. */
  [/\b(?:i'?m|i am|still|been|being|stay(?:ing)?|prefer(?:ably)?)\s+(?:a\s+)?single\b/i, "Single"],
  [/\bsingle\b(?=\s*(?:[.,;!?)]|$)|\s+(?:and|but|now|though|so|yet)\b)/i, "Single"],
];
/** "Prefer not to say" is never guessed: no pattern maps to it. */
export function maritalIn(text: string): string | null {
  /* The status the person AFFIRMS beats a word they merely name. The seed
     control's own label ("Single or married: ") is often echoed back, so a
     bare "single" or "married" in an echo must never win over the affirmed
     one — the same rule as the drink fix on 2026-12-04. */
  const affirmedMarried = /\b(?:i'?m|i am|is)\s*(?:a\s+)?married\b|\bmy (?:wife|husband|spouse)\b/i.test(text);
  const affirmedSingle = /\bnot (?:yet )?married\b|\bunmarried\b|\b(?:i'?m|i am|still|been|being|stay(?:ing)?|prefer(?:ably)?)\s+(?:a\s+)?single\b/i.test(text);
  if (affirmedMarried && !affirmedSingle) return "Married";
  if (affirmedSingle && !affirmedMarried) return "Single";
  /* Neither affirmed: the old first-match order. A modifier "single" ("a
     single room") matches nothing here either. */
  for (const [re, label] of MARITAL_MAP) if (re.test(text)) return label;
  return null;
}

const OCCUPATION_ALLOWED = ["Student", "Working professional", "Homemaker", "Freelancer", "Currently not working", "Retired"];
const OCCUPATION_MAP: [RegExp, string][] = [
  [/\bstudent\b|\bstudying\b|\bin college\b/i, "Student"],
  [/\bhomemaker\b|\bhousewife\b|\bhousehusband\b|\bstay-at-home\b/i, "Homemaker"],
  [/\bfreelanc/i, "Freelancer"],
  [/\bnot working\b|\bbetween jobs\b|\bcareer break\b|\blooking for work\b/i, "Currently not working"],
  [/\bretired\b/i, "Retired"],
  [/\bworking professional\b|\bi work (as|at|in)\b|\bmy (job|work)\b/i, "Working professional"],
];
/** The occupation labels the text pins, catalogue order, never twice. */
export function occupationIn(text: string): string[] {
  const hits = OCCUPATION_MAP.filter(([re]) => re.test(text)).map(([, label]) => label);
  return OCCUPATION_ALLOWED.filter((l) => hits.includes(l));
}

const GENDER_MAP: [RegExp, string][] = [
  /* "Woman" and "female" before "man" and "male": the word boundaries keep
     them apart anyway ("woman" is not "man"), the order is belt and braces. */
  [/\bwoman\b|\bfemale\b|\bgirl\b/i, "Woman"],
  [/\bman\b|\bmale\b|\bguy\b/i, "Man"],
];
/** "Other" and "Prefer not to say" are never guessed from free text. */
export function genderIn(text: string): string | null {
  for (const [re, label] of GENDER_MAP) if (re.test(text)) return label;
  return null;
}

const OPEN_TO_MEET_OPTIONS = [
  "Yes, preferably women",
  "Yes, preferably men",
  "Yes, open to both",
  "Not right now",
] as const;
/** The stored open-to-meet option the text pins, or null. This is a
    gender preference ONLY (2026-12-03): occupation, student status and the
    rest are never part of the choice — matching layers those on later from
    the profile, so asking for them here would double-ask. A stated
    preference wins over plain openness; plain openness with no gender said
    means both are welcome, which is exactly what "open to both" stores. */
export function openToMeetIn(text: string): string | null {
  /* \bmen\b does not match inside "women" — the word boundary sees to it. */
  const women = /\bwomen\b|\bfemale\b/i.test(text);
  const men = /\bmen\b|\bmale\b/i.test(text);
  const either = /\bboth\b|\beither\b|\bany gender\b|\bmen or women\b/i.test(text);
  const open =
    /\bopen to (meet|meeting)\b|\b(looking|hoping|happy|would like|would love) to meet\b/i.test(text) ||
    /\bprefer/i.test(text);
  if (open) {
    if (either || (women && men)) return OPEN_TO_MEET_OPTIONS[2];
    if (women) return OPEN_TO_MEET_OPTIONS[0];
    if (men) return OPEN_TO_MEET_OPTIONS[1];
    return OPEN_TO_MEET_OPTIONS[2];
  }
  if (/\bnot (open to meeting|looking to meet|right now)\b|\brather not\b/i.test(text))
    return OPEN_TO_MEET_OPTIONS[3];
  return null;
}

const REASON_MAP: [RegExp, string][] = [
  [/\bstaycation\b|\btravell?ing\b|\bon holiday\b/i, "I'm here on a staycation or travelling"],
  [/\bfor (my )?studies\b|\bto study\b|\bfor college\b/i, "I moved for my studies"],
  [/\bhomemaker\b|\bhousewife\b/i, "I'm a homemaker, not working right now"],
  /* PM report 2026-12-04: "Why was this question asked? I already informed
     in the earlier screen that I moved as my husband was transferred." The
     person HAD said why — a spouse's transfer — but the map matched only
     the verb "transferred", so "husband's posting", "got posted here",
     "his transfer" read as no reason at all, the coverage rule skipped the
     wired reason question, and the deep-dive re-asked what was already
     answered. Every transfer phrasing is a job reason: the noun
     ("husband's transfer"), the verb ("was transferred"), and the posting
     forms ("posted to", "posting at", "husband's posting"). */
  [/\bfor (a )?(job|work)\b|\bnew job\b|\btransfer(red)?\b|\b(husband|wife|spouse|his|her|my)('?s)? (transfer|posting|job|work)\b|\bpost(ed|ing) (here|to|at)\b|\bgot posted\b/i, "I moved for a job"],
];
/** "Something else" is never guessed; the wired question has free text for it. */
export function reasonIn(text: string): string | null {
  for (const [re, label] of REASON_MAP) if (re.test(text)) return label;
  return null;
}

/** The first clause a set of patterns captures from free text, cleaned and
    capped, or null. Free-text fields (profession, passion, dislikes, native
    place) are stored in the person's own words; a clause the patterns can
    bracket verbatim is those words, and anything they cannot bracket is
    left for the wired question — never paraphrased, never summarised. */
/* Chip answers are chained in one box, often without punctuation, so a
    clause capture can run past the end of its chip into the NEXT chip's
    starter (2026-12-03: her native place was stored as "Patna About a
    place: I have moved to Mum"). Every captured clause is cut at the
    first starter it meets — longest starters first, so a prefix of
    another starter never wins. */
const SEED_CUT = new RegExp(
  ABOUT_YOU_SEEDS
    .map((s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .sort((a, b) => b.length - a.length)
    .join("|"),
  "i",
);
const cutAtSeed = (clause: string): string => clause.split(SEED_CUT)[0].trim();

function clauseIn(text: string, patterns: RegExp[], cap: number): string | null {
  for (const re of patterns) {
    const m = text.match(re);
    const raw = m?.[1] ?? m?.[0];
    if (!raw) continue;
    const clause = cutAtSeed(raw.replace(/\s+/g, " ").trim()).slice(0, cap).trim();
    if (clause.length >= 2) return clause;
  }
  return null;
}

/** "I work as a product manager" → stored exactly that way, whatever the
    phrasing ("my job is product management" means the same thing here). */
export function professionIn(text: string): string | null {
  const m =
    /* The chip's own shape (2026-12-03): "What I do: I'm a content
       writer" pins the clause with its article. Article required, so
       "What I do: I work as a product manager" falls through to the
       next pattern, and "What I do: I don't know yet" pins nothing. */
    text.match(/\bwhat i do:\s*i(?:'m| am)?\s+(an?\s+[^.!?]{2,80})/i) ??
    text.match(/\bi work as\s+([^.!?]{2,80})/i) ??
    text.match(/\bmy (?:job|role|work) is\s+([^.!?]{2,80})/i);
  if (!m) return null;
  /* Cut at the next chip starter: chained answers run on without
     punctuation ("...content writer I'm passionate about gardening"). */
  const what = cutAtSeed(m[1].replace(/\s+/g, " ").trim()).slice(0, 80).trim();
  return what.length >= 2 ? `I work as ${what}` : null;
}

/** "I'm passionate about reading and trekking" → the clause, their
    words. People answer the one passion question in several sentence
    shapes ("I'm passionate about gardening. Hobbies include painting."),
    so every clause is gathered, de-duplicated, and kept — dropping any
    of them would lose a thing the person actually said. */
export function passionIn(text: string): string | null {
  const patterns = [
    /* The chip starter (2026-12-03): "My hobbies and passions: gardening
       and painting" - the clause after the colon is their own words. */
    /\bhobbies and passions:\s*([^.!?]{2,80})/i,
    /\bpassionate about\s+([^.!?]{2,80})/i,
    /\bhobb(?:y|ies)\s+(?:are|is|include|includes)\s+([^.!?]{2,80})/i,
    /\bfor fun,?\s+i\s+(?:like|love|enjoy|play|do)\s+([^.!?]{2,80})/i,
  ];
  const seen = new Set<string>();
  const clauses: string[] = [];
  for (const re of patterns) {
    const raw = text.match(re)?.[1];
    if (!raw) continue;
    /* Cut at the next chip starter, like every clause read. */
    const clause = cutAtSeed(raw.replace(/\s+/g, " ").trim()).slice(0, 80).trim();
    if (clause.length < 2) continue;
    const key = clause.toLowerCase();
    if (!seen.has(key)) { seen.add(key); clauses.push(clause); }
  }
  return clauses.length ? clauses.join(" and ") : null;
}

/** "I hate crowded malls" → the whole statement, verb and all, so it reads
    back the way the review screen prints it ("Ally will never suggest: …"). */
export function nosIn(text: string): string | null {
  const m =
    text.match(/\bstrictly no\s+([^.!?]{2,80})/i) ??
    text.match(/\bi (?:hate|dislike|can'?t stand|never want)\s+([^.!?]{2,80})/i);
  if (!m) return null;
  const statement = m[0].replace(/\s+/g, " ").trim().slice(0, 90).trim();
  return statement.length >= 2 ? statement : null;
}

/** "I'm originally from Lucknow" → "Lucknow". A place name, not an address. */
export function nativePlaceIn(text: string): string | null {
  const said = clauseIn(
    text,
    [
      /\boriginally from\s+([^.!?]{2,40})/i,
      /\bnative place is\s+([^.!?]{2,40})/i,
      /\bmy hometown is\s+([^.!?]{2,40})/i,
      /\bi'?m from\s+([^.!?]{2,40})/i,
    ],
    40
  );
  if (said === null) return null;
  /* The wired question is a Profile field now, picked from the validated
     list and stored as one shape, "City, State". Free text is read into
     the same shape: a bare city the list knows becomes "Lucknow, Uttar
     Pradesh"; anything else ("a village near Kochi") is kept verbatim —
     never paraphrased, never guessed. */
  const hit = MOVE_FROM_CITIES.find((c) => c.city.toLowerCase() === said.trim().toLowerCase());
  return hit ? cityState(hit) : said;
}

/* --------------------------------------------------------- the gap pass --- */

export interface FollowUp {
  /** The coverage key whose structured value is about to be lost. */
  gap: string;
  /** The deep-dive question, in Ally's voice, about the gap only. */
  prompt: string;
  /** One line under it: why Ally is asking again when it just said it
      wouldn't ask twice. */
  help: string;
}

/** The one follow-up a free-text answer still owes Ally, or null when the
    answer is complete enough. A gap counts only when BOTH hold:

      - coverage says the topic was already covered, so the structured
        question is about to be skipped and this is the last chance, AND
      - the structured value is still unknown: no area named, no eating
        stance, no drink style, and the person never answered the field.

    Housing comes first: where someone stays shapes every distance rule and
    the whole settle-in plan, so it is the most expensive value to lose. */
/* ------------------------------------------------- the duplicate guard --- */

/* PM request 2026-12-03: "if it already has an answer, a duplicate
   follow-up question should not appear." A follow-up, wherever it came
   from, must never ask about a field the answers already hold. The
   deterministic follow-ups already refuse (every gap checks !answers.X);
   this guard polices the MODEL's follow-up, which is free text and can
   drift onto an answered topic. Question phrasings, not answer phrasings:
   the regexes read like the QUESTION ("which area...", "veg only..."),
   with word boundaries, so "many" never trips "man". */
const REASKS: Record<string, RegExp> = {
  home_area: /\b(area|locality|neighbou?rhood)s?\b|\bwhere (?:are you staying|do you (?:live|stay))/i,
  anchor_address: /\b(where.*(?:office|college)|(?:office|college) is|your day)/i,
  food_veg: /\bwhat do you eat\b|\bveg\b|\bnon-?veg\b|\bvegetarian\b|\bfood\b/i,
  food_drink: /\bcoffee\b|\btea\b|\bchai\b/i,
  languages: /\blanguages?\b|\bspeak\b/i,
  marital_status: /\bsingle\b|\bmarried\b|\bmarital\b/i,
  gender: /\baddressed\b|\bwoman\b|\bman\b|\bgender\b/i,
  occupation: /\bworking professional\b|\bstudent\b|\bhomemaker\b|\bfreelancer\b|\bwhat do you do\b/i,
  profession: /\bwhat exactly do you do\b|\bwork as\b|\byour work\b|\byour profession\b/i,
  native_place: /\bnative place\b|\boriginally from\b|\bwhere are you (?:from|originally)/i,
  passion: /\bpassionate\b|\bhobb/i,
  weekends: /\bweekends?\b/i,
  free_time: /\bfree evening\b|\bspare time\b|\bdowntime\b/i,
  hopes: /\bhopes?\b|\bhoping\b|\bcomfortable and memorable\b/i,
  absolute_nos: /\bdislike\b|\bnever suggest\b|\babsolute no/i,
  open_to_meet: /\bopen to\b|\bmeeting new people\b|\bcompany\b/i,
};

/** True when the question asks about a field the answers already hold:
    a duplicate, whatever asked it. */
export function reAsksAnswered(question: string, answers: Answers): boolean {
  const q = question.trim();
  if (!q) return false;
  for (const [key, re] of Object.entries(REASKS)) {
    if (answers[key as keyof Answers] && re.test(q)) return true;
  }
  return false;
}

export function followUpFor(key: string, answer: string, answers: Answers): FollowUp | null {
  const text = answer.trim();
  if (!text) return null;

  /* The stay: covered, but no area Ally can store. */
  if (
    coveredBy(text, "where_you_live") &&
    areasIn(text).length === 0 &&
    !answers.home_area
  ) {
    return {
      gap: "home_area",
      prompt: "Whereabouts is that? An area name is plenty.",
      help: "You said where you're staying, but not the area — and Ally won't ask you again later.",
    };
  }

  /* Food: a stance was given (so the food question will be skipped) but no
      eating preference Ally can store came out of it. */
  if (
    coveredBy(text, "food_veg") &&
    eatingIn(text).length === 0 &&
    !answers.food_veg
  ) {
    return {
      gap: "food_veg",
      prompt: "And what do you eat — veg only, eggs, or non-veg too?",
      help: "You mentioned food, but not what you eat — and Ally won't ask you again later.",
    };
  }

  /* Drink: coffee or tea came up, but only as a bare word. A specific style
      ("filter coffee", "black coffee, no sugar") is a real answer; a bare
      "coffee keeps me going" is a mention, and the deep-dive asks how it's
      actually taken. */
  /* The follow-up says the drink the person already named (PM request
      2026-12-03): someone who said "coffee" is never offered green tea.
      The options split by drink — coffee styles for coffee, tea styles
      for tea and chai. */
  const drinkMentioned = drinkIn(text);
  if (
    coveredBy(text, "food_drink") &&
    ["Coffee", "Tea", "Chai"].includes(drinkMentioned ?? "") &&
    !answers.food_drink
  ) {
    const coffeePrompt =
      "And how do you take your coffee — filter coffee, black, cappuccino, or with milk and sugar?";
    const teaPrompt = `And how do you take your ${drinkMentioned!.toLowerCase()} — plain, with milk and sugar, masala, or green tea?`;
    return {
      gap: "food_drink",
      prompt: drinkMentioned === "Coffee" ? coffeePrompt : teaPrompt,
      help: `You said ${drinkMentioned!.toLowerCase()}, but not how you take it — and Ally won't ask you again later.`,
    };
  }

  /* The whole-person gaps (2026-12-03), each AFTER the stay/food/drink
     trio: those shape the plan, these enrich the profile. Same rule as
     above — the gap counts only when coverage was hit (so the wired
     question is about to be skipped) AND the stored value is still
     unknown. */
  if (
    coveredBy(text, "languages") &&
    !LANGUAGES.some((l) => new RegExp(`\\b${l}\\b`, "i").test(text)) &&
    !answers.languages
  ) {
    return {
      gap: "languages",
      prompt: "And which languages do you speak?",
      help: "Languages came up, but not which ones — and Ally won't ask you again later.",
    };
  }
  if (
    coveredBy(text, "marital_status") &&
    !maritalIn(text) &&
    !answers.marital_status
  ) {
    return {
      gap: "marital_status",
      prompt: "And are you single or married?",
      help: "It came up, but not which — and Ally won't ask you again later.",
    };
  }
  if (
    coveredBy(text, "occupation") &&
    occupationIn(text).length === 0 &&
    !answers.occupation
  ) {
    return {
      gap: "occupation",
      prompt: "And what do you do — studying, working, at home, or something else?",
      help: "Your work came up, but not what you do — and Ally won't ask you again later.",
    };
  }
  /* Where the day happens was mentioned but not pinned - "my office or
     college is in Loweer Parel" covered the anchor question while the
     typo pinned nothing (2026-12-03, her review payload: no anchor).
     One deep-dive, before the question is skipped with the answer
     lost. */
  if (
    coveredBy(text, "where_you_work") &&
    !anchorIn(text) &&
    !answers.anchor_address &&
    /* Not when the home area already carries the place: a person who
       just pinned where they live has their bearings, and a second
       follow-up on the same screen is pushy, not curious. */
    !answers.home_area
  ) {
    return {
      gap: "anchor_address",
      prompt: "And where does your day usually happen - the area?",
      help: "You mentioned your office or college, but not where - and Ally won't ask you again later.",
    };
  }
  if (
    answers.is_new === "Yes, I'm new here" &&
    coveredBy(text, "moved_reason") &&
    !reasonIn(text) &&
    !answers.moved_reason
  ) {
    return {
      gap: "moved_reason",
      prompt: "And what brought you here — work, studies, or something else?",
      help: "You said you moved, but not why — and Ally won't ask you again later.",
    };
  }

  return null;
}

/* ----------------------------------------------------- field extraction --- */

/** Free text mapped back to the structured fields Ally stores. Only the
    four fields whose question the coverage rule may have just skipped;
    everything else keeps its own question. Never overwrites a field the
    person already answered — extraction fills gaps, it does not second-
    guess. Returns {} when the text pins nothing new. */
export function extractFields(text: string, answers: Answers): Partial<Answers> {
  const out: Partial<Answers> = {};

  if (!answers.home_area) {
    const areas = areasIn(text);
    if (areas.length > 0) out.home_area = joinedMulti(areas);
  }

  if (!answers.anchor_address) {
    const anchor = anchorIn(text);
    if (anchor) out.anchor_address = anchor;
  }

  if (!answers.food_veg) {
    const eating = eatingIn(text);
    if (eating.length > 0) out.food_veg = joinedMulti(eating);
  }

  if (!answers.food_drink) {
    const drink = drinkIn(text);
    if (drink) out.food_drink = drink;
  }

  if (!answers.languages) {
    const langs = LANGUAGES.filter((l) => new RegExp(`\\b${l}\\b`, "i").test(text));
    if (langs.length > 0) out.languages = joinedMulti(langs);
  }

  /* The whole-person set (2026-12-03): rules only, never the model. The
     same rule as the four above — a field the person already answered is
     never second-guessed, and anything the patterns cannot pin exactly is
     left for the wired question (or the one follow-up below). */
  if (!answers.marital_status) {
    const marital = maritalIn(text);
    if (marital) out.marital_status = marital;
  }
  if (!answers.occupation) {
    const occupation = occupationIn(text);
    if (occupation.length > 0) out.occupation = joinedMulti(occupation);
  }
  if (!answers.gender) {
    const gender = genderIn(text);
    if (gender) out.gender = gender;
  }
  if (!answers.open_to_meet) {
    const open = openToMeetIn(text);
    if (open) out.open_to_meet = open;
  }
  if (!answers.moved_reason) {
    const reason = reasonIn(text);
    if (reason) out.moved_reason = reason;
  }
  if (!answers.profession) {
    const profession = professionIn(text);
    if (profession) out.profession = profession;
  }
  /* PM report 2026-12-03: "I already specified I am a content writer -
     why was I asked whether I am working professional, student, etc.?"
     A stated profession IS the answer to the occupation question, even
     when its words match no occupation label. The label is derived from
     the profession itself: the map first ("freelance writer" is
     Freelancer, "a student" is Student), and any other stated work is
     Working professional, because a profession is work. Deterministic:
     the model proposes the profession, the rules decide the label. */
  if (!answers.occupation && (out.profession ?? answers.profession)) {
    const said = out.profession ?? answers.profession ?? "";
    /* A specific label wins on its own: "a freelance writer" is
       Freelancer, never "Working professional | Freelancer". */
    const specific = occupationIn(said).filter((l) => l !== "Working professional");
    out.occupation = joinedMulti(specific.length > 0 ? specific : ["Working professional"]);
  }
  if (!answers.native_place) {
    const nativePlace = nativePlaceIn(text);
    if (nativePlace) out.native_place = nativePlace;
  }
  if (!answers.passion) {
    const passion = passionIn(text);
    if (passion) out.passion = passion;
  }
  /* The day-topics the chips ask for, pinned from their own starters
     (PM report 2026-12-03: the Profile said "not set yet" for weekends
     and goals she had answered in the chips — the coverage rule skipped
     the questions, and nothing pinned the fields). The starter is
     deterministic, so the completion IS the person's answer; the cut
     stops it at the next chip. Never over a field already answered. */
  if (!answers.weekends) {
    const m = text.match(/Weekends, I like to\s+([^.!?]{2,200})/i);
    const said = m ? cutAtSeed(m[1].replace(/\s+/g, " ").trim()) : null;
    if (said) out.weekends = `I like to ${said}`;
  }
  if (!answers.hopes) {
    const m = text.match(/What I'm hoping for here:\s*([^.!?]{2,200})/i);
    const said = m ? cutAtSeed(m[1].replace(/\s+/g, " ").trim()) : null;
    if (said) out.hopes = said;
  }
  if (!answers.absolute_nos) {
    const nos = nosIn(text);
    if (nos) out.absolute_nos = nos;
  }

  return out;
}

/* PM request 2026-12-03: no "— noted, so the ... question is already
   answered" tails, no "— noted", no "private as always". Each line is just
   the plain fact, in the person's words. */
/* The drink labels that sit in the EATING question's option list (chips),
   from EATING_DRINK_MAP: they are what the person DRINKS, never eats. */
const DRINK_LABELS = ["Green tea", "Black coffee", "Coffee lover", "Tea lover"];

/** What a follow-up (or a plain extraction) filled, in the person's words,
    for the "Ally noted" notice. "You're staying in Koramangala", one line. */
export function notedLines(extracted: Partial<Answers>): string[] {
  const lines: string[] = [];
  if (extracted.home_area) {
    const areas = extracted.home_area.split(MULTI_SEP);
    lines.push(areas.length > 1
      ? `You're considering ${areas.join(", ")}.`
      : `You're staying in ${areas[0]}.`);
  }
  if (extracted.anchor_address)
    lines.push(`Where your day happens: ${correctSpelling(extracted.anchor_address)}.`);
  /* PM report 2026-12-04: "this is incorrectly written ... **Ally noted a
     few things from what you said.** What you eat: Tea lover. Your coffee."
     Two wrongs in one notice. A DRINK label never says what the person
     EATS, so it is never listed under "What you eat"; when only drink
     labels were pinned there is no eating line at all. And the drink line
     was a bare fragment ("Your coffee."), so it now reads the way the
     review screen reads: "To drink, tea." */
  if (extracted.food_veg) {
    const eaten = extracted.food_veg.split(MULTI_SEP)
      .filter((l) => !DRINK_LABELS.includes(l));
    if (eaten.length > 0) lines.push(`What you eat: ${eaten.join(", ")}.`);
  }
  if (extracted.food_drink) {
    lines.push(extracted.food_drink === "None"
      ? "To drink, you have no coffee or tea."
      : `To drink, ${extracted.food_drink.toLowerCase()}.`);
  }
  if (extracted.languages)
    lines.push(`You speak ${extracted.languages.split(MULTI_SEP).join(", ")}.`);
  if (extracted.marital_status)
    lines.push(`You're ${extracted.marital_status.toLowerCase()}.`);
  if (extracted.occupation)
    lines.push(`What you do: ${extracted.occupation.split(MULTI_SEP).join(", ")}.`);
  if (extracted.gender)
    lines.push(`You'd like to be addressed as ${extracted.gender === "Woman" ? "a woman" : "a man"}.`);
  if (extracted.open_to_meet)
    lines.push(`You're open to finding company for everyday things.`);
  if (extracted.moved_reason)
    lines.push(`Why you're here: ${extracted.moved_reason.toLowerCase()}.`);
  if (extracted.profession)
    lines.push(`${correctSpelling(extracted.profession.replace(/^I work as/, "You work as"))}.`);
  if (extracted.native_place)
    lines.push(`Your native place is ${correctSpelling(extracted.native_place)}.`);
  if (extracted.passion)
    lines.push(`What you're passionate about: ${correctSpelling(extracted.passion)}.`);
  if (extracted.absolute_nos)
    lines.push(`Ally will never suggest: ${correctSpelling(extracted.absolute_nos)}.`);
  return lines;
}

/* ------------------------------------------------ both passes, one result --- */

/** PM question 2026-12-03: "isn't AI evaluating all the previous answers
    before surfacing next questions? Why is only keyword search done?"
    The answer is BOTH, and this is the join. The model pass returns the
    four STRUCTURED picks (validated against the stored option lists);
    the deterministic pass pins the FREE-TEXT fields (profession, passion,
    native place, weekends, hopes, and the label derivations) from the
    person's own words. Without this merge, turning the model ON would
    LOSE every free-text pin - the keyword pass never ran on that path.
    Merge rule: a key both passes claim keeps the DETERMINISTIC value,
    because it is text-supported by construction; the model adds only
    what the rules missed (a phrasing the patterns do not know). */
export function mergeExtractions(
  model: Partial<Answers>,
  rules: Partial<Answers>,
): Partial<Answers> {
  return { ...model, ...rules };
}

/* ------------------------------------------- model output, made safe to store --- */

/** The stored eating labels, one canonical spelling — what the model's
    array items are matched against. */
const EATING_ALLOWED = [
  "Veg only", "Eggitarian", "Chicken and fish, no red meat", "Non-veg, red meat too",
  "Coffee lover", "Tea lover", "Green tea", "Black coffee",
  "North Indian", "South Indian", "American", "Mexican", "Thai", "Continental", "Jain food",
];


/** What the clarify API route returns, whichever source produced it. The
    page treats both sources identically; only this module and the route
    know which is which. */
export interface ClarifyResult {
  /** The deep-dive question, or null when the answer was complete enough.
      From the model, `gap` says which field it probes ("model" when the
      model chose the question itself). */
  followUp: FollowUp | null;
  /** Fields to fill, already validated and already joined with MULTI_SEP.
      Empty is a fine answer: it means the text pinned nothing new. */
  extracted: Partial<Answers>;
  /** "mistral" when the live call answered, "rules" when the deterministic
      pass did (no key, a timeout, a refusal, or an off-spec reply). */
  source: "mistral" | "rules";
  /** True only when the answer signalled real distress (PRD 8.6): then
      nothing was extracted and no follow-up is asked; the page shows the
      helplines instead. Absent/undefined means no such signal. */
  distress?: boolean;
  /** Wired questions to skip because the answer already covered them or
      they cannot matter to this person (prompt v4's screen). Keys only,
      already validated against the upcoming list by validSkips. */
  skip?: string[];
}

/* ------------------------------------------- a model follow-up, judged askable --- */

/** A follow-up is asked over a plain text box, answered in a few typed
    words. One that tells the person to "pick all that fit", "select" or
    "choose from the list" describes a chip form Ally never shows on that
    card — a person reading it over an empty text box sees a broken
    question (the live defect of 2026-12-03). Such a follow-up is DROPPED,
    never reworded: the deterministic pass asks the same gap in Ally's own
    voice, or nothing. The model proposes, the rules decide. */
const PICKING_RE = /\b(pick|select|choose|tap|check)\b/i;

/** True when a model-written follow-up can be asked over the plain text
    box as it stands. */
export function followUpAskable(text: string): boolean {
  return text.trim() !== "" && !PICKING_RE.test(text);
}

/** A wired question the model may be asked to screen, reduced to what the
    screen and the validation need. */
export interface UpcomingQuestion {
  key: string;
  prompt: string;
  mandatory: boolean;
}

/** The question keys a model may ever name in skip_questions: the coverage
    topics, and ONLY those (the 2026-12-03 over-skip fix). "Already covered"
    is the one claim a model can make about a free-text answer, so a skip is
    honored only when the question's topic is a topic the answer could have
    stated — checkable, because the deterministic coverage read can confirm
    or replace it later. Everything else is dropped:

      - the private and preference set (how to address you, age group, what
        you'd spend, the check-in consent): no free-text answer can cover
        them, so a model claiming they were "already covered" is guessing;
      - the situational set (found a place, areas, stay length, moved with,
        office or college): irrelevance there is a RULE the catalogue's
        appliesWhen already applies (a settled resident never sees
        has_place), and a model second-guessing the rule is how questions
        that mattered quietly vanished — the defect this guard exists for. */
const MODEL_SKIPPABLE = new Set(Object.keys(COVERS));

/** The model's proposed skips, reduced to what the flow can honor: keys
    that really are in the upcoming list, never a mandatory question (the
    R-03 divergence is a PM decision, not the model's), never a question
    whose topic a free-text answer cannot state, never a duplicate.
    Everything else is dropped — the same rule as every other model
    output: the model proposes, the rules decide. */
export function validSkips(
  requested: unknown,
  upcoming: UpcomingQuestion[],
  answer: string
): string[] {
  if (!Array.isArray(requested)) return [];
  const skippable = new Set(upcoming.filter((q) => !q.mandatory).map((q) => q.key));
  /* Grounded in the person's own words (PM request 2026-12-03): a skip
      counts only if the deterministic coverage regex for that topic
      actually matched the answer. "About a place: NA NA" is a chip tapped
      and left empty — it grounds nothing, so the model cannot use it to
      skip the housing questions, and they are asked later as usual.
      The model proposes; the rules decide. */
  return [...new Set(requested)].filter(
    (k): k is string =>
      typeof k === "string" &&
      skippable.has(k) &&
      MODEL_SKIPPABLE.has(k) &&
      coveredBy(answer, k)
  );
}

/** The model's raw JSON, reduced to what Ally can actually store. THE RULE:
    the model proposes, the rules decide. Every value must match a stored
    option exactly (an area is one of the city's known areas, a preference one of
    EATING_PREFERENCES, a language one of LANGUAGES); anything else is
    dropped, never "corrected" into a near match. Free-text fields are kept
    only as plain sentences, capped, stripped of anything that looks like
    markup or a prompt injection trying to change Ally's instructions. Fields
    the person already answered are not overwritten. An empty object is a
    perfectly good result. */
/**
 * @param source where the extraction came from. The rules pass is built
 *        FROM the answer text, so whatever it pins is by construction
 *        supported by the person's own words. The model pass is not: a
 *        model may claim a label the person never said (2026-12-03, her
 *        run: "Non-veg, red meat too" pinned from an answer that named no
 *        meat at all, because a label in the allowed list was enough).
 *        For the model, a food label counts only when the person's OWN
 *        words support it - the deterministic read of the same text must
 *        find it. An unsupported claim is dropped and the question asks
 *        instead, which is honest; a wrong pin is not.
 * @param answer the free text the claims were read from. Required for
 *        the model pass; the rules pass already read it.
 */
export function sanitizeExtracted(
  raw: unknown,
  answers: Answers,
  source: "rules" | "mistral" = "rules",
  answer = "",
): Partial<Answers> {
  const out: Partial<Answers> = {};
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;

  const pick = (key: string, allowed: string[]): string[] => {
    const v = r[key];
    if (!Array.isArray(v)) return [];
    return allowed.filter((a) => v.includes(a));
  };

  if (!answers.home_area) {
    const picked = pick("home_area", knownAreaNames());
    if (picked.length > 0) out.home_area = joinedMulti(picked);
  }
  if (!answers.food_veg) {
    let eating = pick("food_veg", EATING_ALLOWED);
    if (source === "mistral" && answer) {
      const supported = new Set(eatingIn(answer));
      eating = eating.filter((label) => supported.has(label));
    }
    if (eating.length > 0) out.food_veg = joinedMulti(eating);
  }
  if (!answers.languages) {
    const langs = pick("languages", LANGUAGES);
    if (langs.length > 0) out.languages = joinedMulti(langs);
  }
  if (!answers.food_drink && typeof r.food_drink === "string") {
    const drink = r.food_drink
      .replace(/[<>`*_]/g, "") // no markup, no markdown, no backticks
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    if (drink) out.food_drink = drink;
  }

  /* ---- the free-text and whole-person fields (PM 2026-12-03: "WHY WAS
     THE AI NOT CALLED" - the model was never asked; now it may propose,
     and these rules decide). A model claim on a FREE-TEXT field counts
     only when the person's own words support it: every word of the claim
     (three letters or more) must appear in the answer. The rules pass
     is exempt, being built FROM the answer text. */
  const freeTextFields: [keyof Answers, number][] = [
    ["profession", 120], ["native_place", 80], ["passion", 160],
    ["weekends", 160], ["hopes", 200],
  ];
  /* Scaffolding the model adds while re-voicing ("I work as...", "I'm
     originally from...") must not fail the support test: the CONTENT
     words must be the person's, the connective ones are Ally's. */
  const SCAFFOLD = new Set([
    "work", "works", "working", "from", "about", "with",
    "like", "likes", "hoping", "passionate", "originally",
  ]);
  const supports = (claim: string): boolean => {
    if (source !== "mistral") return true;
    if (!answer.trim()) return false;
    const said = answer.toLowerCase();
    return claim
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !SCAFFOLD.has(w))
      .every((w) => said.includes(w));
  };
  for (const [field, cap] of freeTextFields) {
    const key = field as string;
    if (answers[field]) continue;
    const v = r[key];
    if (typeof v !== "string") continue;
    const claim = v
      .replace(/[<>`*_]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, cap);
    if (claim && supports(claim)) out[field] = claim;
  }
  /* Whole-person labels: the model may only name what the deterministic
     read of the same text already finds (the 2026-12-03 false-pin rule,
     applied to marital status and gender exactly as to food). */
  if (!answers.marital_status && typeof r.marital_status === "string") {
    const found = maritalIn(answer);
    if (found === r.marital_status) out.marital_status = found;
  }
  if (!answers.gender && typeof r.gender === "string") {
    const found = genderIn(answer);
    if (found === r.gender) out.gender = found;
  }

  return out;
}

