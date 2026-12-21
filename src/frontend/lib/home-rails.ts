/* How a rebuilt home rail is reconciled with the one the person was just
   looking at.

   PM 2026-12-17, constitutional: "curation must NEVER vanish on like/dislike
   clicks." Every like drops both home-list requests and rebuilds them from a
   live fetch, and that fetch returns a different order and a different tail
   call to call. The store already noticed cards the rebuild had dropped and
   put them back - but it PUSHED them onto the end of the list, while Home
   renders `basics.slice(0, 4)`. A card sitting third was faithfully restored
   into sixth place and disappeared off the screen anyway (PM report
   2026-12-20: "the recommendation vanishes after a few rounds of
   like/dislike/bookmark"). A card the rebuild merely reordered below fourth
   was not even noticed, because nothing was missing from the list.

   So the rule is about ORDER, not membership: what the person has already
   been shown stays where it was, and anything new comes after it. A rail
   that reshuffles under someone every time they press a thumb is the bug,
   not the ranking. */

/** The rebuilt list reconciled with the last good one.
 *
 *  Everything `good` holds comes first, in the order it already had - the
 *  cards still in `fresh`, and the ones it dropped that `allowed` still
 *  permits. Whatever `fresh` genuinely adds follows, in its own order.
 *
 *  `allowed` is the hard filters: a place crossed out, an absolute no, or a
 *  build that actually enforced area membership. Those were removed on
 *  purpose and must stay removed - this only protects cards that fell out
 *  through ranking churn. */
export function mergeKeepingOrder<T>(
  fresh: readonly T[],
  good: readonly T[],
  keyOf: (x: T) => string,
  allowed: (x: T) => boolean,
): T[] {
  const freshByKey = new Map<string, T>();
  for (const f of fresh) freshByKey.set(keyOf(f), f);

  const out: T[] = [];
  const placed = new Set<string>();
  for (const g of good) {
    const k = keyOf(g);
    if (placed.has(k)) continue;
    /* The rebuild's own row wins when it has one - it carries this call's
       distance, travel time and opening hours. The position is the only
       thing taken from `good`. */
    const live = freshByKey.get(k);
    if (live === undefined && !allowed(g)) continue;
    out.push(live ?? g);
    placed.add(k);
  }
  for (const f of fresh) {
    const k = keyOf(f);
    if (placed.has(k)) continue;
    out.push(f);
    placed.add(k);
  }
  return out;
}

/* ------------------------------------------------------------- the rails -- */

/** How many Essentials Home actually renders.
 *
 *  It lives here because two other things have to agree with it: For You
 *  excludes whatever Essentials has "already shown", and the events rail
 *  drops an event whose venue is "already shown". Both used to read the
 *  WHOLE Essentials list while the screen rendered four of it, so a place
 *  sitting ninth - invisible - still took a card off For You and still
 *  suppressed its venue's event. */
/* 4 -> 5 on 2026-12-21. PM: "see all shows all essentials. by default
   show 5 essentials."

   THIS IS THE DEFAULT, AND IT IS SHARED. The For You rail excludes the
   essentials Home shows, so a place is never on two rails at once (PM
   2026-12-14, "Same recommendation eg park name cant be part of
   Essentials, You might like to explore these and events. It can be part
   of only 1 of these 3"). "See all" can now go past these five to the
   whole list, and that tail is deduplicated on the Home screen itself -
   see the note there for why the tail gives way rather than For You. */
export const ESSENTIALS_SHOWN = 5;

/** How many picks one curation holds.
 *
 *  AI call 5 (picks-writer.v3) is handed the candidates WITH what the places
 *  API returned about each - what kind of place, how described, how far, how
 *  rated, roughly what it costs - and the person's profile from onboarding,
 *  and only its top few survive: the model SELECTS, it does not merely order
 *  (PM 2026-12-20: "only relevant recommendation must be displayed").
 *
 *  The anti-vanish merge has to respect that cut. Re-adding every card a
 *  rebuild dropped grows the rail past it, so places the model judged least
 *  relevant come back and accumulate with each round of feedback. Keeping
 *  the ORDER the person saw is the promise; keeping MORE than the curation
 *  was ever meant to show is not. */
export const CURATION_SIZE = 5;

/** How many essentials are CURATED, as against the five that are shown.
 *
 *  PM 2026-12-21, twice: "Essentials must show 5 recommendations by default
 *  but when the user clicks show all, all the essentials must be displayed."
 *  With CURATION_SIZE the rail held exactly five, so "See all" had nothing
 *  to reveal and never appeared. The essentials rail therefore curates a
 *  POOL: the first five are the model's own top five, unchanged, and the
 *  rest sit behind the control.
 *
 *  Only this rail. "You might like to explore these" is a taste judgement
 *  where the model SELECTS (PM 2026-12-20) and stays at CURATION_SIZE; a
 *  chemist or a clinic is a categorical need, and there is no sense in
 *  which the sixth-nearest one is not an essential. */
export const ESSENTIALS_POOL = 24;

type EventLike = { title: string; startsAt: string; placeName: string };

/** A name as it is compared: case and padding are not differences. */
const fold = (s: string): string => s.trim().toLowerCase();

/** Events at venues the person is NOT already looking at.
 *
 *  PM 2026-12-14: a recommendation "can be part of only 1 of these 3". An
 *  event has no place id - it is a title, a date and a booking link - so the
 *  venue's name is the only thing it shares with a pick. An event with no
 *  venue shares nothing and is always kept. */
export function withoutShownVenues<E extends { placeName?: string }>(
  events: readonly E[],
  shownNames: readonly string[],
): E[] {
  const shown = new Set(shownNames.map(fold).filter(Boolean));
  return events.filter((e) => {
    const venue = fold(e.placeName ?? "");
    return venue === "" || !shown.has(venue);
  });
}

/** Does this event answer something the person said they like?
 *
 *  Interests arrive as the review's own words ("Live music", "Cafes"), and
 *  an event names itself in its title and its venue. A tag shorter than
 *  three characters is not a signal - it would match most of the alphabet -
 *  and a trailing "s" is not a difference worth missing a match over. */
function matchesInterest(e: EventLike, interests: readonly string[]): boolean {
  const text = `${fold(e.title)} ${fold(e.placeName ?? "")}`;
  for (const raw of interests) {
    const tag = fold(raw);
    if (tag.length < 3) continue;
    const singular = tag.endsWith("s") ? tag.slice(0, -1) : tag;
    if (singular.length < 3) continue;
    if (text.includes(singular)) return true;
  }
  return false;
}

/** When an event starts, for ordering. An unreadable date sorts last rather
 *  than throwing the whole rail. */
const startOf = (e: EventLike): number => {
  const t = new Date(e.startsAt).getTime();
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
};

/** Events in the order the person should meet them: the ones answering what
 *  they told Ally they like first, then soonest within each group. Nothing
 *  is dropped - relevance decides the ORDER, never whether an event exists.
 *  That matters: a thin week should still show what there is. */
export function rankEvents<E extends EventLike>(
  events: readonly E[],
  interests: readonly string[],
): E[] {
  return [...events].sort((a, b) => {
    const ai = matchesInterest(a, interests) ? 0 : 1;
    const bi = matchesInterest(b, interests) ? 0 : 1;
    if (ai !== bi) return ai - bi;
    return startOf(a) - startOf(b);
  });
}

/** Events that have not already happened.
 *
 *  Used when a last-good list stands in for a search that came back empty:
 *  the rail must not vanish, but it must never resurrect something that is
 *  over. The day of grace covers an event running this evening (PRD 11.5),
 *  the same window the events client itself applies. */
export function stillUpcoming<E extends EventLike>(events: readonly E[], now = Date.now()): E[] {
  return events.filter((e) => {
    const t = new Date(e.startsAt).getTime();
    return Number.isFinite(t) && t >= now - 86_400_000;
  });
}

/* ------------------------------------------------- asking for many kinds --- */

/** How many kinds go into one Places call.
 *
 *  ONE, measured. The live API answers a call with the most PROMINENT
 *  places across every type in it, so ANY sharing lets the loud kind take
 *  the whole quota. Measured against HSR Layout: at three kinds a call,
 *  the candidate pool went from 20 to 39 but seven kinds still came back
 *  empty - grocery had eaten school, hospital had eaten physio and
 *  dentist, a community centre had eaten the salon. At one kind a call
 *  nothing is left to crowd anything.
 *
 *  The calls run in PARALLEL, so sixteen kinds cost one round trip rather
 *  than sixteen (PM 2026-12-16: "User Login takes > 30 seconds"). */
export const CATEGORIES_PER_GROUP = 1;

/** How many results each of those calls asks for. Enough that a kind with
 *  several good answers nearby keeps them, small enough that one group
 *  cannot refill the whole rail on its own. */
export const PER_GROUP_RESULTS = 8;

/** A list this short is fetched in one call - see categoryGroups. */
export const SINGLE_CALL_MAX = 4;

/**
 * The categories a rail asked for, split into the calls that will fetch
 * them. ALLY'S OWN CATEGORY NAMES throughout - the Places client converts
 * them to Google types itself, so handing it types would convert twice and
 * match nothing.
 *
 * A SHORT LIST STAYS ONE CALL. The non-essential rail asks for four kinds
 * and gets a fair spread from one call; splitting it would spend three
 * more for nothing. Only a list long enough to crowd itself out is split.
 *
 * PM report 2026-12-21, measured against HSR Layout: sixteen essential
 * kinds in one twenty-result call returned twenty shops - no pharmacy, no
 * school, no park, no bus stand.
 */
export function categoryGroups(categories: string[]): string[][] {
  if (categories.length === 0) return [];
  /* A short list stays ONE call: four kinds of eating-and-shopping place
     spread fairly on their own, and three more calls would buy nothing. */
  if (categories.length <= SINGLE_CALL_MAX) return [categories];
  const out: string[][] = [];
  for (let i = 0; i < categories.length; i += CATEGORIES_PER_GROUP)
    out.push(categories.slice(i, i + CATEGORIES_PER_GROUP));
  return out;
}
