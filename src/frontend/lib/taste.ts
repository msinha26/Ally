/* ===========================================================================
   Curation signals - who the person is, and what they have told Ally.

   Three inputs become one ranked list:

     LOCATION     the area they are searching, handled upstream: distance and
                  travel time are measured from it (lib/store.ts buildPicks).
     PERSONALITY  the profile builder's output - initiative, socialEnergy,
                  pace - mapped to preferences here.
     LIKES        the places they liked, plus the lines Ally has learned and
                  they can delete.

   TWO RULES SHAPE THIS FILE.

   A signal RANKS, it never FILTERS. The only hard filters in the product are
   the person's absolute nos (R-13) and practical fit - open, affordable,
   reachable. A place that matches nothing about someone still appears, lower
   down, because the alternative is a product that quietly narrows until it
   only ever offers one kind of thing.

   Every lift carries a sentence saying why. Personalisation that cannot be
   seen is indistinguishable from a popularity list (PRD 4.7), and the person
   can delete any learned line that produced one (R-07).

   Pure functions, no I/O: every input is an argument, so every test is
   deterministic. Imports nothing from the AI layer (ADR-0005).
   =========================================================================== */

import type { Profile } from "./types";

export interface TasteSignals {
  /** quality name -> 0..1 weight, from likes and learned lines. */
  qualities: Record<string, number>;
  /** Where each weight came from. A reason must name the signal it actually
      came from: telling someone "like the places you've liked before" when
      they have liked nothing is a small lie, and they cannot act on it. */
  qualitySource: Record<string, "like" | "learned">;
  /** category name -> 0..1 weight. */
  categories: Record<string, number>;
  prefersQuiet: boolean;
  prefersLively: boolean;
  prefersClose: boolean;
  prefersWellKnown: boolean;
  /** One line per active signal, in the person's own terms. */
  because: string[];
}

export interface LikedPlace {
  name: string;
  categories: string[];
  qualities: string[];
}

/** A like is worth this much, and four of the same thing saturate it. */
const PER_LIKE = 0.25;

export function tasteSignals(input: {
  personality: Profile["personality"];
  interests: string[];
  learnings: string[];
  likedPlaces: LikedPlace[];
}): TasteSignals {
  const { personality, interests, learnings, likedPlaces } = input;
  const qualities: Record<string, number> = {};
  const qualitySource: Record<string, "like" | "learned"> = {};
  const categories: Record<string, number> = {};
  const because: string[] = [];

  /* ---- personality ----
     The profile builder produces these three from the person's own answers
     and nothing else (ai-calls.md section 4). They are soft nudges: an
     introvert is offered the quiet end of a list first, not a shorter list. */
  const prefersQuiet = personality.socialEnergy === "introvert";
  const prefersLively = personality.socialEnergy === "extrovert";
  let prefersClose = personality.pace === "slow";
  const prefersWellKnown = personality.initiative === "low";

  if (prefersQuiet) because.push("you said you prefer your own company");
  if (prefersLively) because.push("you said you like being around people");
  if (personality.pace === "slow") because.push("you take things at your own pace");
  if (prefersWellKnown) because.push("somewhere easy to walk into the first time");

  /* ---- likes ----
     A like is the clearest thing a person ever says about their taste, so it
     weighs more than anything inferred. */
  const liked = likedPlaces.slice(0, 40);
  for (const p of liked) {
    for (const q of p.qualities) {
      qualities[q] = Math.min(1, (qualities[q] ?? 0) + PER_LIKE);
      qualitySource[q] = "like";
    }
    for (const c of p.categories) categories[c] = Math.min(1, (categories[c] ?? 0) + PER_LIKE);
  }
  if (liked.length > 0) {
    const names = liked.slice(0, 2).map((p) => p.name).join(" and ");
    because.push(`you liked ${names}`);
  }

  /* ---- what Ally has learned ----
     Each of these is a line the person can read on Settings and delete, and
     deleting it removes the signal (R-07). */
  for (const line of learnings) {
    const l = line.toLowerCase();
    if (/too far|far away/.test(l)) {
      prefersClose = true;
      because.push("you found earlier suggestions too far away");
    }
    if (/quiet|calm|loud/.test(l)) {
      qualities.quiet = Math.min(1, (qualities.quiet ?? 0) + PER_LIKE);
      qualitySource.quiet ??= "learned";
    }
    if (/outdoor|green|garden/.test(l)) {
      qualities.outdoor = Math.min(1, (qualities.outdoor ?? 0) + PER_LIKE);
      qualitySource.outdoor ??= "learned";
    }
    if (/expensive|costly/.test(l)) because.push("you found earlier suggestions too expensive");
  }

  /* ---- interests ----
     Stated at onboarding, weaker than a like because nobody chooses an
     interest with a particular place in mind. */
  for (const i of interests) {
    const k = i.toLowerCase();
    categories[k] = Math.min(1, (categories[k] ?? 0) + 0.15);
  }

  return {
    qualities, qualitySource, categories,
    prefersQuiet, prefersLively, prefersClose, prefersWellKnown, because,
  };
}

export interface FitInput {
  question: string;
  signals: TasteSignals;
  budgetMinor: number | null;
}

export interface FitOutput {
  /** 0..1. An input to computeConfidence, never a confidence itself. */
  score: number;
  /** Why this place scored what it did, for the Source popover. */
  because: string[];
  /** What it scored DOWN on: something Ally KNOWS about this person set
      against something the API SAID about this place. Both halves are
      sourced, so these are safe to show as the reason for a low
      confidence (constitution rule 1).

      PM 2026-12-07, verbatim: "Pls provide valid reason behind
      low/medium high confidence --> 'low confidence - only a partial
      match for what you asked'. It could be something like 'You may
      prefer quiet places but this place is generally crowded.' etc. DO
      NOT MAKE ANY REASON. REASON MUST BE BASED ON THE INFO WE HAVE
      ABOUT HE USER."

      fitFor recorded only its HITS. The misses moved the score and were
      then discarded, so computeConfidence got a bare number and could
      only answer with a constant. Nothing here is new knowledge - it is
      the half of a comparison Ally already makes. */
  against: string[];
}

/**
 * How well one place fits one person asking one question.
 *
 * WHAT THEY ASKED FOR OUTWEIGHS WHAT ALLY INFERRED. Someone who asks for
 * somewhere lively gets somewhere lively, whatever their profile says: a
 * profile is a prior, a question is a statement.
 */
export function fitFor(
  place: {
    name: string;
    categories: string[];
    qualities: string[];
    distanceM: number;
    priceMinor: number | null;
    rating: number | null;
    reviewCount: number | null;
  },
  { question, signals, budgetMinor }: FitInput,
): FitOutput {
  const q = question.toLowerCase();
  const has = (re: RegExp) => place.qualities.some((x) => re.test(x));
  const because: string[] = [];
  const against: string[] = [];
  let score = 0.3;

  /* ---- 1. what they asked for, this time ---- */
  const asked: Array<[RegExp, RegExp, string]> = [
    [/\b(quiet|calm|peaceful|read|work)\b/, /quiet|calm/, "quiet, which is what you asked for"],
    [/\b(lively|busy|buzzing|social)\b/, /lively|busy/, "lively, which is what you asked for"],
    [/\b(outdoor|green|garden|park)\b/, /outdoor|green/, "outdoors, which is what you asked for"],
    [/\b(early|morning)\b/, /early|morning/, "open early, which is what you asked for"],
    [/\b(late|night)\b/, /late/, "open late, which is what you asked for"],
  ];
  for (const [inQuestion, inPlace, line] of asked) {
    if (inQuestion.test(q) && has(inPlace)) { score += 0.3; because.push(line); }
  }
  /* The asked-for thing the place does NOT have. Only said when the API
     actually returned qualities for the place - absent data is not a
     mismatch, and claiming it would be the guess rule 1 forbids. */
  if (place.qualities.length > 0) {
    for (const [inQuestion, inPlace, line] of asked) {
      if (inQuestion.test(q) && !has(inPlace)) {
        against.push(`you asked for somewhere ${line.split(",")[0]}, and this one is not described that way`);
      }
    }
  }

  /* ---- 2. what they have liked before ---- */
  let likedLift = 0;
  let fromALike = false;
  for (const qual of place.qualities) {
    const w = signals.qualities[qual] ?? 0;
    if (w > 0) {
      likedLift += w * 0.12;
      if (signals.qualitySource[qual] === "like") fromALike = true;
    }
  }
  for (const cat of place.categories) {
    const w = signals.categories[cat] ?? 0;
    if (w > 0) {
      likedLift += w * 0.08;
      if (signals.categories[cat] !== undefined && signals.qualitySource[cat] === "like") fromALike = true;
    }
  }
  if (likedLift > 0) {
    score += Math.min(0.2, likedLift);
    /* Name the signal that actually applied. PM 2026-12-03: the
       meta-commentary ("what you told Ally you prefer") is gone; PM
       2026-12-17: the generic "your preferences" line below every
       recommendation is gone too - only the liked-places signal is named. */
    if (fromALike) because.push("like the places you've liked before");
  }

  /* ---- 3. who they are ----
     Half the weight of an explicit ask, deliberately. */
  if (signals.prefersQuiet && has(/quiet|calm/)) { score += 0.12; because.push("quiet, which suits you"); }
  if (signals.prefersLively && has(/lively|busy/)) { score += 0.12; because.push("lively, which suits you"); }
  /* The PM's own example: "You may prefer quiet places but this place is
     generally crowded." Both halves are facts Ally holds - the
     preference from her profile or a learning she can delete, the
     busyness from the place payload. */
  if (signals.prefersQuiet && has(/lively|busy|crowded/)) {
    against.push("you tend to prefer quiet places, and this one is described as busy");
  }
  if (signals.prefersLively && has(/quiet|calm/)) {
    against.push("you tend to prefer livelier places, and this one is described as quiet");
  }
  if (signals.prefersWellKnown && (place.reviewCount ?? 0) >= 500) {
    score += 0.08;
    because.push("somewhere plenty of people already go");
  }

  /* ---- 4. how far it actually is ----
     Distance is measured from the area being searched, upstream.

     A CONTINUOUS PENALTY, not a threshold. With live Google data the
     candidate pool is large, and a stepped bonus let a quiet place 17 km and
     67 minutes away outrank a quiet place 2 km away - every step above the
     top band scored identically, so character decided everything. Nothing
     about a café is worth an hour each way on a rail that says "near me".

     It stays a penalty, never a filter: the worst case still scores above
     the floor, so a distant place is offered last rather than hidden
     (R-13). */
  const closeM = signals.prefersClose ? 1200 : 1500;
  /* The closeness still lifts the score, but says nothing: the card already
     carries the distance and "X min away by walk / 2-wheeler / car", so a
     "short walk away" line would repeat one and guess the other. */
  if (place.distanceM <= closeM) score += 0.15;
  else if (place.distanceM <= closeM * 2) score += 0.08;

  /* Beyond about 3 km it costs, rising with the distance and capped so it
     can always be outweighed by an explicit ask plus strong fit. */
  const farM = Math.max(0, place.distanceM - 3000);
  if (farM > 0) score -= Math.min(0.5, (farM / 1000) * 0.035);
  if (signals.prefersClose && farM > 0) score -= Math.min(0.1, (farM / 1000) * 0.008);

  /* ---- 5. what it costs, and what others make of it ---- */
  if (budgetMinor !== null && place.priceMinor !== null && place.priceMinor <= budgetMinor) {
    score += 0.08;
  }
  if (budgetMinor !== null && place.priceMinor !== null && place.priceMinor > budgetMinor) {
    against.push("it costs more than the most you said you'd usually spend");
  }
  if ((place.rating ?? 0) >= 4.3) score += 0.06;

  /* A signal reorders; it never removes. The floor keeps a place that fits
     nothing about this person in the list, lower down (R-13). */
  /* Distance is a miss only when she has SAID distance matters - the
     learning "too far away", which she can read and delete on Settings.
     Everyone else gets the distance on the card and judges it. */
  if (signals.prefersClose && place.distanceM > 3000) {
    against.push("you have told Ally earlier suggestions were too far, and this one is further out");
  }
  return { score: Math.max(0.05, Math.min(1, score)), because, against };
}

/**
 * Which KINDS of place to look at when the question names none - the For-you
 * rail, mostly.
 *
 * This used to be a fixed list of café, park and library for everyone, which
 * decided the answer before any ranking ran: no sociable place was ever a
 * candidate, so an extrovert's profile could not change anything. The
 * candidate set has to come from the person too, or personalisation is only
 * reordering a list someone else chose.
 *
 * Widens, never narrows: everybody gets the everyday kinds, and who they are
 * adds to that.
 */
export function defaultCategories(signals: TasteSignals): string[] {
  const out = new Set<string>(["cafe", "park"]);

  if (signals.prefersQuiet) { out.add("library"); out.add("bookshop"); }
  if (signals.prefersLively) { out.add("restaurant"); out.add("late night"); }
  if (!signals.prefersQuiet && !signals.prefersLively) {
    out.add("library");
    out.add("restaurant");
  }

  /* Anything they have actually liked is always worth looking at again. */
  for (const [cat, weight] of Object.entries(signals.categories)) {
    if (weight > 0) out.add(cat);
  }

  return [...out];
}
