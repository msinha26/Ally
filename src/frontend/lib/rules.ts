/* ===========================================================================
   Fixed rules - docs/specs/fixed-rules.md

   PRD 8.5 lists these as "not AI". They are pure functions with no I/O: every
   input is an argument, so every test is deterministic.

   This module must never import from the AI layer. A fixed rule can never be
   influenced by a model's output (ADR-0005).
   =========================================================================== */

import type {
  AccountRole, Area, Confidence, HelperSettings, PlaceFlag, RequestKind,
  SafetyFlagView, User,
} from "./types";

export class RuleViolation extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "RuleViolation";
    this.code = code;
  }
}

/* ------------------------------------------------------------- distance --- */

/** The CEILING. Nothing may search further without widening (R-09). */
export const PLACE_RADIUS_KM = 20;
export const PEOPLE_RADIUS_KM = 20;

/**
 * What "near me" means on the For-you rail.
 *
 * Not the ceiling. From any central Bengaluru area a 20 km circle covers most
 * of the city, so every area in the picker returned three or four of the same
 * five places and changing it looked like it did nothing. A rail that says
 * "near me" has to search a neighbourhood.
 *
 * An explicit question may still widen to PLACE_RADIUS_KM: this is the
 * default for a browse, not a limit on an ask.
 */
export const NEARBY_RADIUS_KM = 5;

/**
 * The radius searched when the person said where by LANDMARK or by
 * sharing their position, rather than by picking an area.
 *
 * PM 2026-12-14, verbatim: "if landmark is entered or 'where am I' are
 * selected, fetch events/cafes / esentials/ etc within 10 km of the
 * place and then AI will review these places and user profile to
 * determine the final recommendation."
 *
 * Wider than NEARBY_RADIUS_KM on purpose, and only for these two. An
 * AREA is a neighbourhood and 5 km covers it; a landmark or a live
 * position is a POINT the person is standing at or heading to, and
 * what is worth knowing about around a point reaches further than one
 * neighbourhood. A fixed rule, in code, never in a prompt (PRD 8,
 * constitution 6).
 */
export const LANDMARK_RADIUS_KM = 10;

/**
 * THE TWO LISTS, as the PM named them (2026-12-14, verbatim): essentials
 * are "STORS, HOSPITALS, CLINICS, PARK, SCHOOLS, COLLEGES, SALON" and
 * non-essentials "MALLS, CAFES, EATERIES ETS".
 *
 * Fixed rules, in code, never in a prompt (constitution 6): WHAT IS
 * FETCHED is decided here, and the model only ever chooses among what
 * came back. Groceries, pharmacy and transport stay in the essential
 * list - they were already there and are plainly essential; the PM's
 * list adds to it rather than cutting it down.
 */
/**
 * ESSENTIAL IS A BASIC HUMAN NEED, in the PM's own words (2026-12-14):
 * "Categorise someying as esstential if it is the basic need of human -
 * provided education, provides food, provides water, provides clothes,
 * provides health, treatment, cure and physical/mental well being."
 *
 * So, in that order: education; food and water; clothes; health; and
 * wellbeing.
 *
 * PM 2026-12-20 WIDENED it, and restored two things an earlier reading had
 * moved out: "essentials such as hospitals, pharmacy, schools, grocery
 * store, bus stand, metro station", "essentials could be stationary shops
 * too, Bank ATM, park too", and "salon is essential (grooming related),
 * meditation center too, any doctor's clinic (if exists in the area) is
 * essential too".
 *
 * A salon and a bus stop HAD been taken off this list as wants rather than
 * needs. Both are back: getting about is how a newcomer reaches any of the
 * rest, and grooming is upkeep, not indulgence - PM 2026-12-14's own list
 * had said "SALON" all along. Meditation joins health under the
 * definition's own "physical/mental well being", and stops depending on
 * somebody having said they meditate.
 *
 * Google has no type for drinking water (checked live), so a grocery is
 * where water is bought.
 */
export const ESSENTIAL_CATEGORIES = [
  "school", "college",
  "grocery",
  "clothing",
  "pharmacy", "clinic", "hospital", "physio", "dentist",
  "gym", "park",
  /* PM 2026-12-20: "essentials could be stationary shops too, Bank ATM,
     park too, etc", alongside "hospitals, pharmacy, schools, grocery
     store, bus stand, metro station". Getting about, getting cash and
     buying the ordinary things a new home needs are basic needs in the
     same sense as medicine - nobody says out loud that they like an ATM.
     `store` also honours PM 2026-12-14's own list, which named "STORS"
     among the essentials and was never carried across. */
  "transport", "bank", "store",
  /* PM 2026-12-20: "salon is essential (grooming related), meditation
     center too". Grooming is upkeep rather than indulgence, and
     meditation sits under the definition's own "physical/mental well
     being" - beside the gym and the park, and no longer waiting for
     somebody to have said they meditate. */
  "salon", "yoga or meditation",
];

/** "ETS" is the PM's et cetera: the taste-led categories join these.
 *  Nothing here may also be essential - a place belongs to ONE rail. */
/* A salon left this list on 2026-12-20 - see ESSENTIAL_CATEGORIES. No kind
   may sit on two rails. */
export const NON_ESSENTIAL_CATEGORIES = ["mall", "cafe", "eatery", "restaurant"];

/* PM 2026-12-16: a grocery CHAIN typed by Google only as a mall or a
   generic store (D-Mart is the reported case) is still a grocery source -
   "provides food" is the essential test. Name-matched chains count as
   grocery, in code, alongside the type mapping. */
export function isGroceryStoreName(name: string): boolean {
  return /\b(d\s*-?\s*mart|dmart|big\s*bazaar|reliance\s*(fresh|smart|supermarket)|spencer'?s|more\s*(megastore|supermarket|hyper)|star\s*bazaar|hypercity|kirana|kirana\s*store)\b/i.test(name);
}

/**
 * WHO CAME WITH THEM CHANGES WHAT THEY NEED.
 *
 * PM 2026-12-14, verbatim: "IF USER MOVED IN WITH PET SUCH AS DOG OR CAT
 * OR BIRDS, THE CURATION RECOMMENDATION SHOULD INCLUDE PET RELATED
 * STORES, CLINICS OR PLACES IF THEY EXIST WITHIN THE SELECTED AREA.
 * SIMILARLY IF USER MOVED WITH GRAND PARENTS THEN CURATION
 * RECOMMENDATION SHOULD INCLUDE SOMETHING RELEVANT FOR OLDER PEOPLE IF
 * THAT EXISTS IN THE SELECTED AREA."
 *
 * The TAG is the model's: it reads "my boyfriend and my dog" and returns
 * a closed-set household_needs value, because no keyword rule may read a
 * person's words (PM rule 2026-12-04). What each tag then MEANS is fixed
 * here, in code, never in a prompt (constitution 6) - and "if they
 * exist" is the Places call's own answer, not something Ally promises.
 */
export const HOUSEHOLD_ESSENTIALS: Record<string, string[]> = {
  /* A vet and somewhere to buy food are not optional with an animal. */
  pet: ["pet store", "vet"],
  /* Pharmacy, hospital and clinic are already essential for everyone;
     physio is what an older household adds to them. */
  older_adults: ["physio", "pharmacy", "hospital", "clinic"],
  /* A school and a doctor are what a family with children needs to
     function; the fun is on the explore rail below. */
  children: ["school", "clinic"],
};

/** The same households, on the things-to-explore rail. */
export const HOUSEHOLD_EXPLORE: Record<string, string[]> = {
  pet: ["dog park", "park"],
  older_adults: ["park"],
  /* PM 2026-12-14: "EVEN IF THEY HAVE MOVED WITH KIDS, INCLUDE
     RECOMMENDATION RELEVANT FOR KIDS TOO." */
  children: ["playground", "park", "kids outing", "toy store", "ice cream", "bookshop"],
};

/**
 * WHAT SOMEBODY SAID THEY LIKE, turned into kinds of place to look for.
 *
 * PM 2026-12-14, verbatim: "When the user specifies in tell me about
 * yourself, about what she likes, what she does, try to find whether
 * there could be recommendation based on that ... if the user said that
 * I like to paint, then we can suggest painting schools. If the user
 * likes dancing, we can suggest dancing centers. If the user says that
 * she's religious or she's spiritual or she does meditation, then maybe
 * we can recommend Shri Shri Art of Living Center ... if the user says,
 * I like coffee, I like green tea, then ... cafes where she can find
 * matcha ... AI MUST INTELLIGENTLY RECOMMEND."
 *
 * The READING is the model's - it has her sentences, and no keyword rule
 * may touch them (PM 2026-12-04). It returns closed tags; this table
 * says what each one means, in code and never in a prompt (constitution
 * 6). Whether any such place EXISTS nearby is the Places call's answer,
 * and the ranker then decides what is worth showing her.
 */
export const INTEREST_CATEGORIES: Record<string, string[]> = {
  art: ["art", "cultural centre"],
  crafts: ["art", "store"],
  dance: ["dance", "cultural centre"],
  music: ["music", "cultural centre"],
  films: ["cinema"],
  reading: ["bookshop", "library"],
  /* A meditation or spirituality answer. Art of Living and its like are
     typed as a yoga studio or a community centre on the map; a place of
     worship is offered only when the answer actually says faith. */
  yoga_meditation: ["yoga or meditation", "cultural centre"],
  faith: ["place of worship"],
  fitness: ["gym", "sport"],
  swimming: ["swimming"],
  outdoors: ["outdoors", "park"],
  sports: ["sport"],
  /* "I like coffee", "I like green tea": somewhere to drink it and
     somewhere to buy it. */
  coffee_tea: ["cafe", "tea house", "grocery"],
  cooking: ["grocery", "store"],
};

/* WHY THIS WAS RECOMMENDED, in the person's own terms.
 *
 * PM 2026-12-14: "Rather than saying partial match, etc., which gives no
 * value, we should mention the reason ... your preference for greenery,
 * or your love for food, or ... because you moved in with your pet ...
 * because you moved in with kids, that is why we are recommending
 * school or college ... there could be so many recommendations which
 * are obvious, like grocery store. We know that it is important. User
 * will not say that I love grocery store, but grocery store is
 * important for survival ... Make it short."
 *
 * Fixed sentences, in code, never written by a model (constitution 6),
 * and each one tied to something the person actually said or to a need
 * nobody has to say. They are SHORT on purpose - this sits in a small
 * card, not a paragraph.
 */
const WHY_INTEREST: Record<string, string> = {
  art: "you sketch and paint",
  crafts: "you make things by hand",
  dance: "you dance",
  music: "you're into music",
  films: "you watch films",
  reading: "you read",
  yoga_meditation: "you meditate",
  faith: "faith matters to you",
  fitness: "you work out",
  swimming: "you swim",
  outdoors: "you like being outdoors",
  sports: "you play sport",
  coffee_tea: "coffee and tea are your thing",
  cooking: "you cook",
};

const WHY_HOUSEHOLD: Record<string, string> = {
  pet: "you moved with a pet",
  older_adults: "you moved with older family",
  children: "you moved with children",
};

/** The obvious ones nobody says out loud, and why they still matter. */
const WHY_ESSENTIAL: Record<string, string> = {
  school: "school matters when there are children with you",
  college: "somewhere to study, close by",
  grocery: "food and water, close to home",
  clothing: "somewhere to buy clothes",
  pharmacy: "medicine you can reach quickly",
  clinic: "somewhere to be seen when you're unwell",
  hospital: "worth knowing before an emergency, not during one",
  physio: "treatment within reach",
  gym: "somewhere to keep moving",
  park: "green space does the mind good",
  /* PM 2026-12-20. Each says the NEED, never a preference: nobody has to
     tell Ally they like a bus stand. */
  transport: "getting about without a car",
  bank: "cash and a bank you can reach",
  store: "the ordinary things a new home needs",
  salon: "somewhere for a haircut",
  "yoga or meditation": "somewhere to sit quietly with yourself",
};

/** The reason a place is being shown, or null when there is none to
 *  give. What the person SAID comes first; a basic need explains itself. */
export function whyRecommended(input: {
  /** Ally's own category names this place answered. */
  matched: readonly string[];
  interestTags: readonly string[];
  householdTags: readonly string[];
}): string | null {
  const matched = new Set(input.matched);
  const from = (tags: readonly string[], table: Record<string, string[]>, why: Record<string, string>) =>
    tags.find((t) => (table[t] ?? []).some((c) => matched.has(c)));

  const byInterest = from(input.interestTags, INTEREST_CATEGORIES, WHY_INTEREST);
  if (byInterest) return WHY_INTEREST[byInterest] ?? null;

  const house = input.householdTags.find((t) =>
    [...(HOUSEHOLD_ESSENTIALS[t] ?? []), ...(HOUSEHOLD_EXPLORE[t] ?? [])].some((c) => matched.has(c)));
  if (house) return WHY_HOUSEHOLD[house] ?? null;

  const essential = ESSENTIAL_CATEGORIES.find((c) => matched.has(c));
  if (essential) return WHY_ESSENTIAL[essential] ?? null;

  /* The explore rail's own kinds. Nobody says "I love grocery stores",
     and nobody says "I would like a mall" either - but the person can
     still be told why they are looking at one. */
  const explore = NON_ESSENTIAL_CATEGORIES.find((c) => matched.has(c));
  return explore ? WHY_EXPLORE[explore] ?? null : null;
}

const WHY_EXPLORE: Record<string, string> = {
  cafe: "somewhere to sit with a coffee",
  eatery: "somewhere to eat near you",
  restaurant: "somewhere to eat near you",
  mall: "shopping without going far",
};

/** Every category an interest's tags ask for, de-duplicated. */
export function interestCategories(tags: string[]): string[] {
  return [...new Set(tags.flatMap((t) => INTEREST_CATEGORIES[t] ?? []))];
}

/** Every category a household's tags ask for, de-duplicated. */
export function householdCategories(
  tags: string[], table: Record<string, string[]>,
): string[] {
  return [...new Set(tags.flatMap((t) => table[t] ?? []))];
}

/** The commute a person is offered by default when they said they want to
 *  live near the office or college (PM 2026-12-09: "would a max distance of
 *  10 km be fine to commute?"), and the cap on what the housing panel may
 *  SUGGEST (PM 2026-12-10, verbatim: "NEVER SHOW LOCATION GREATER THAN 10 KM
 *  IF USER NEVER MENTIONED ANY LOCATION GREATER THAN 10 KM DURING
 *  ONBOARDING"). An area the person chose themselves is shown whatever its
 *  distance - that is the one thing they need to see - but Ally never puts
 *  a farther area in front of someone who asked for a near one. */
export const ANCHOR_PREFERRED_KM = 10;

/** The widest the housing corner may suggest from the office/college/
 *  hospital: 20 km, and ONLY when the person answered the 10 km question
 *  with "further is fine too" / "anywhere is fine" (2026-12-15 housing
 *  spec). Never used when that question was not shown. */
export const HOUSING_FAR_KM = 20;

/* PM 2026-12-16: a report popup takes up to 2 screenshots as proof, each at
   most 5 MB. One set of constants so the client dialog, the server action
   and the tests all enforce the same limit. */
export const REPORT_MAX_SHOTS = 2;
export const REPORT_MAX_SHOT_BYTES = 5 * 1024 * 1024;

const EARTH_M = 6_371_008.8;

export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(s));
}

/** Only places may ever look beyond 20 km, and only when the person asks. */
export function mayWiden(kind: RequestKind): boolean {
  return kind === "places";
}

export function assertRadius(radiusKm: number, kind: RequestKind): void {
  if (radiusKm > PLACE_RADIUS_KM && !mayWiden(kind)) {
    throw new RuleViolation("radius_not_widenable");
  }
}

export function placeWithinRadius(distanceM: number, radiusKm: number): boolean {
  return distanceM <= radiusKm * 1000; // inclusive on the boundary
}

/**
 * People to meet. TWO conditions, both required, and the city check runs
 * FIRST: two points 15 km apart can sit in different cities, and PRD 8.3
 * forbids matching people across cities outright. A distance-first
 * implementation passes every distance test and still breaks the rule.
 */
export function personMatchable(
  candidate: { cityId: string; centroid: { lat: number; lng: number } },
  asker: { cityId: string; centroid: { lat: number; lng: number } },
): boolean {
  if (candidate.cityId !== asker.cityId) return false;
  return metresBetween(candidate.centroid, asker.centroid) <= PEOPLE_RADIUS_KM * 1000;
}

/** Locals to ask: within 20 km of the AREA ASKED ABOUT, not of the asker. */
export function localAskable(helperArea: Area, questionArea: Area, radiusKm = PEOPLE_RADIUS_KM): boolean {
  if (helperArea.cityId !== questionArea.cityId) return false;
  return metresBetween(helperArea.centroid, questionArea.centroid) <= radiusKm * 1000;
}

/* ---------------------------------------------------------- absolute no --- */

export function normaliseNo(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/s\b/g, "");
}

/** A HARD FILTER. A matching candidate is removed, never demoted (R-13). */
export function stripAbsoluteNos<T extends { categories: string[]; name: string }>(
  candidates: T[],
  absoluteNos: string[],
): T[] {
  if (absoluteNos.length === 0) return candidates;
  const nos = absoluteNos.map(normaliseNo).filter(Boolean);
  return candidates.filter((c) => {
    const haystack = [...c.categories.map(normaliseNo), normaliseNo(c.name)];
    return !nos.some((no) => haystack.some((h) => h.includes(no)));
  });
}

/* ------------------------------------------------------------ visibility -- */

function notPaused(h: HelperSettings, now: Date): boolean {
  return !h.pausedUntil || new Date(h.pausedUntil) <= now;
}

export function visibleForCompany(h: HelperSettings, now = new Date()): boolean {
  return (h.role === "company" || h.role === "both") && !h.stopped && notPaused(h, now);
}

export function visibleForQuestions(h: HelperSettings, now = new Date()): boolean {
  return (h.role === "answer" || h.role === "both") && !h.stopped && notPaused(h, now);
}

export function publicSummaryShowable(s: { visible: boolean; agreedAt: string | null }): boolean {
  return s.visible && s.agreedAt !== null;
}

/* -------------------------------------------------------- helper limits --- */

export type HelperSkipReason =
  | "stopped" | "paused" | "outside_hours" | "weekly_limit_reached"
  | "topic_mismatch" | "area_mismatch" | "role_mismatch";

/**
 * Checks run in this order and the FIRST failure is the returned reason,
 * because the reason is recorded and feeds the riskiest-assumption metrics.
 */
export function helperNotifiable(args: {
  settings: HelperSettings;
  notifiedThisWeek: number;
  topic: string | null;
  areaId: string;
  forCompany: boolean;
  now: Date;
  /** City-wide ask (landmark/position origin): the helper's own area list
     does not gate - any local of the same city is notifiable (PM 2026-12-16). */
  cityWide?: boolean;
}): { ok: true } | { ok: false; reason: HelperSkipReason } {
  const { settings: s, notifiedThisWeek, topic, areaId, forCompany, now } = args;

  if (s.stopped) return { ok: false, reason: "stopped" };
  if (!notPaused(s, now)) return { ok: false, reason: "paused" };

  const roleOk = forCompany ? visibleForCompany(s, now) : visibleForQuestions(s, now);
  if (!roleOk) return { ok: false, reason: "role_mismatch" };

  const window = s.hours[now.getDay()];
  if (window) {
    const mins = now.getHours() * 60 + now.getMinutes();
    const [from, to] = window.map(toMinutes) as [number, number];
    // A window that crosses midnight belongs to the day it starts on.
    const inside = to > from ? mins >= from && mins <= to : mins >= from || mins <= to;
    if (!inside) return { ok: false, reason: "outside_hours" };
  }

  // null is NOT zero. It means the helper set no limit.
  if (s.weeklyLimit !== null && notifiedThisWeek >= s.weeklyLimit) {
    return { ok: false, reason: "weekly_limit_reached" };
  }

  if (!args.cityWide && !s.areas.includes(areaId)) return { ok: false, reason: "area_mismatch" };

  // An empty topics list means no preference, not no topics.
  if (topic && s.topics.length > 0 && !s.topics.some((t) => t.toLowerCase().includes(topic.toLowerCase()))) {
    return { ok: false, reason: "topic_mismatch" };
  }

  return { ok: true };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

/* ----------------------------------------------------------------- labels -- */

/* ------------------------------------------------------ rhythm clashes -- */

/* Does a new slot land on top of one the person already keeps?
 *
 * PM 2026-12-07: "on the rhythm screen, the user can select, okay, this
 * item on this date, and the system should validate, saying that, okay,
 * you already have some item added in your calendar. Maybe you need to, at
 * this time, maybe you need to add this item to some other slot."
 *
 * This checks ALLY'S OWN slots, and needs no new permission to do it. The
 * PM also asked for the Google calendar to be read; that is a separate
 * decision, because rhythm-and-calendar.md 3.1 and PRD 10.3 say in so many
 * words that Ally "Reads: Nothing" from the calendar, and quietly turning
 * that into a read is not mine to do. Everything here works with the grant
 * the person has already given - which is none.
 *
 * A clash is a WARNING, never a wall. It is their week, and two things at
 * once is sometimes exactly what they mean (a class that ends as the walk
 * begins). Ally says what it sees and lets them decide (R-25: Ally never
 * sets a slot on its own, and by the same reasoning never refuses one).
 */

/** Minutes past midnight, or null when the text is not a HH:MM time. */
export function minutesOfDay(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export interface SlotWindow {
  id?: string;
  title?: string;
  /** Which place this slot is for, so a screen can tell whether the place
      it is offering is already in the week (PM 2026-12-07). */
  placeId?: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
  active?: boolean;
}

/** Half-open overlap: something ending at 18:00 does not clash with
    something starting at 18:00. Back-to-back is not a conflict. */
export function slotsOverlap(a: SlotWindow, b: SlotWindow): boolean {
  if (a.weekday !== b.weekday) return false;
  const as = minutesOfDay(a.startTime), ae = minutesOfDay(a.endTime);
  const bs = minutesOfDay(b.startTime), be = minutesOfDay(b.endTime);
  if (as === null || ae === null || bs === null || be === null) return false;
  /* A slot that ends before it starts is not a window Ally can reason
     about, so it clashes with nothing rather than with everything. */
  if (ae <= as || be <= bs) return false;
  return as < be && bs < ae;
}

/** Every active slot the candidate would sit on top of. Its own id never
    clashes with itself, so an edit does not report the thing being edited. */
export function slotClashes(candidate: SlotWindow, existing: readonly SlotWindow[]): SlotWindow[] {
  return existing.filter(
    (e) => e.active !== false && e.id !== candidate.id && slotsOverlap(candidate, e),
  );
}

/**
 * Two free windows of the same length on the same day, one before the
 * clash and one after, for "maybe you need to add this item to some other
 * slot". Empty when the day has no room, which is itself worth saying.
 *
 * Only ever suggests, never moves anything: the person picks.
 */
export function freeSlotsNear(
  candidate: SlotWindow,
  existing: readonly SlotWindow[],
  opts: { dayStart?: string; dayEnd?: string } = {},
): Array<{ startTime: string; endTime: string }> {
  const cs = minutesOfDay(candidate.startTime);
  const ce = minutesOfDay(candidate.endTime);
  const from = minutesOfDay(opts.dayStart ?? "06:00") ?? 360;
  const to = minutesOfDay(opts.dayEnd ?? "23:00") ?? 1380;
  if (cs === null || ce === null || ce <= cs) return [];
  const length = ce - cs;

  const busy = existing
    .filter((e) => e.active !== false && e.id !== candidate.id && e.weekday === candidate.weekday)
    .map((e) => [minutesOfDay(e.startTime), minutesOfDay(e.endTime)] as const)
    .filter((w): w is readonly [number, number] => w[0] !== null && w[1] !== null && w[1] > w[0])
    .sort((a, b) => a[0] - b[0]);

  const fits = (start: number) =>
    start >= from && start + length <= to &&
    !busy.some(([bs, be]) => start < be && bs < start + length);

  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  /* The nearest fit before the clash, and the nearest after. Searched in
     15-minute steps: finer is false precision for a weekly routine. */
  let before: number | null = null;
  for (let t = cs - 15; t >= from; t -= 15) if (fits(t)) { before = t; break; }
  let after: number | null = null;
  for (let t = cs + 15; t + length <= to; t += 15) if (fits(t)) { after = t; break; }

  const out: Array<{ startTime: string; endTime: string }> = [];
  if (before !== null) out.push({ startTime: hhmm(before), endTime: hhmm(before + length) });
  if (after !== null) out.push({ startTime: hhmm(after), endTime: hhmm(after + length) });
  return out;
}

/* A rhythm slot repeats WEEKLY; a calendar block happens ONCE, on a date.
 * To compare them, each block is folded onto the weekday it falls on.
 *
 * PM 2026-12-07: "provide user's calenday visibility into rythm else user
 * might book at conflicting slot."
 *
 * Folding loses information on purpose, and the screen must not overclaim
 * because of it: a dentist on one Friday becomes "Friday 16:00-17:00 has
 * something in your calendar", which is true of that Friday and not of
 * every Friday. So these are reported as a SOFT clash - something to look
 * at - and never as the firm "you already have X here" that Ally's own
 * weekly slots get. They also carry no title: the freebusy scope cannot
 * return one, so there is none to leak.
 *
 * Times are read in Asia/Kolkata, the one timezone Ally runs in
 * (constitution rule 10), so a block is folded onto the day the person
 * actually lives it rather than onto a UTC day.
 */
export function busyAsWeekly(
  blocks: ReadonlyArray<{ start: string; end: string }>,
): SlotWindow[] {
  const out: SlotWindow[] = [];
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const DAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  const read = (iso: string): { weekday: number; hhmm: string } | null => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const parts = fmt.formatToParts(d);
    const wd = DAY[parts.find((p) => p.type === "weekday")?.value ?? ""];
    const hh = parts.find((p) => p.type === "hour")?.value;
    const mm = parts.find((p) => p.type === "minute")?.value;
    if (wd === undefined || !hh || !mm) return null;
    return { weekday: wd, hhmm: `${hh}:${mm}` };
  };

  for (const b of blocks) {
    const from = read(b.start);
    const to = read(b.end);
    if (!from || !to) continue;
    /* A block running past midnight would fold onto two different days.
       Rather than invent the split, the part on the first day is kept and
       the remainder is left alone - an overclaim is worse than a gap. */
    const end = to.weekday === from.weekday ? to.hhmm : "23:59";
    if (minutesOfDay(end) === null || minutesOfDay(end)! <= minutesOfDay(from.hhmm)!) continue;
    out.push({
      id: `busy-${b.start}`,
      title: "something in your calendar",
      weekday: from.weekday,
      startTime: from.hhmm,
      endTime: end,
      active: true,
    });
  }
  return out;
}

/* ------------------------------------------------------- housing backup -- */

/* Housing sites Ally will point at when someone is still looking for a
   place, as a BACKUP to asking locals.

   PM 2026-12-07, verbatim: "houssing websites can also be shown in the
   curtion page where at he right side we are showing - looking for house
   -- connect with locals -->> Also try Credible housing websites, as a
   backup. NoBroker / Housing.com".

   Why this is not a listings feature, and does not touch constitution
   rule 8 ("No listings, no scraping, no commission, no ads, no paid
   placement"): Ally renders no property, no price and no availability,
   fetches nothing from these sites and scrapes nothing. It is a pointer
   to the open web, which is what the PRD Role already promises -
   "reliable websites to find a house for someone whose first job is
   logistics". Asking locals stays the primary action, above this, which
   is the PM's own framing: "as a backup".

   Why a hardcoded list is allowed here when PM rule 2026-12-06 says to
   remove hardcoded data: that rule is about DATA presented as though it
   were fetched - seeded places, invented areas. These two are neither
   fetched nor claimed to be. They are a fixed rule, named by the PM, and
   constitution rule 6 says fixed rules live in code.

   The order is the PM's and carries no ranking. There is no commercial
   relationship with either site, no referral code, and nothing is earned
   if someone clicks - which is why the links are rel="nofollow": Ally
   passes them no SEO value either. A site is added or removed here only
   on the PM's say-so, never by a model and never by popularity. */
export const HOUSING_SITES: ReadonlyArray<{ name: string; url: string }> = [
  { name: "NoBroker", url: "https://www.nobroker.in/" },
  { name: "Housing.com", url: "https://housing.com/" },
];

export interface Label { code: "broker" | "business"; text: string }

export function labelsFor(u: Pick<User, "accountFlags">): Label[] {
  const out: Label[] = [];
  if (u.accountFlags.includes("broker")) out.push({ code: "broker", text: "Broker" });
  if (u.accountFlags.includes("business")) out.push({ code: "business", text: "Business" });
  return out;
}

/** No suggestion is ever paid for. Always false; the function exists so the
    test exists. */
export function mayPromote(): false {
  return false;
}

/* --------------------------------------------------------------- lanterns -- */

export const HOST_PLANS_MIN_LANTERNS = 25;

/** Earned ONLY on a yes. Replying alone earns none; no answer is not a yes. */
/** Configurable Lantern amounts - the PM's rule, a recorded divergence
    from R-19 ("a yes is the only thing that awards a Lantern"): a
    meaningful helper reply earns MEANINGFUL_REPLY, and a helped-yes adds
    HELPED_BONUS more (3 total for a conversation that ended well). The
    amounts live here so tuning them is one edit, mirrored into the
    database's lantern_config table. */
export const LANTERN_CONFIG = { meaningful_reply: 1, helped_bonus: 2 } as const;

/** A helper's reply that the assessment judged a meaningful answer. */
export function meaningfulReplyFor(): { delta: number; reason: "meaningful_reply" } {
  return { delta: LANTERN_CONFIG.meaningful_reply, reason: "meaningful_reply" };
}

/** The asker said the conversation helped: the bonus, on top of whatever
    the reply already earned. */
export function lanternFor(outcome: { helped: boolean } | null): { delta: number; reason: "helped_bonus" } | null {
  if (!outcome || !outcome.helped) return null;
  return { delta: LANTERN_CONFIG.helped_bonus, reason: "helped_bonus" };
}

/** An upheld report zeroes the total, by compensating entry, not a wipe. */
export function lanternResetFor(u: { lanterns: number }): { delta: number; reason: "report_upheld_reset" } | null {
  if (u.lanterns === 0) return null;
  return { delta: -u.lanterns, reason: "report_upheld_reset" };
}

export function badgeFor(total: number): string | null {
  if (total >= 30) return "Trusted local";
  if (total >= 15) return "Helpful local";
  if (total >= 5) return "New helper";
  return null;
}

/* ----------------------------------------------------------- verification -- */

export const VERIFICATION_DAYS = 14;

export function verificationDueAt(signedUpAt: Date): Date {
  return new Date(signedUpAt.getTime() + VERIFICATION_DAYS * 86_400_000);
}

export function daysLeft(dueAt: string, now = new Date()): number {
  return Math.max(0, Math.ceil((new Date(dueAt).getTime() - now.getTime()) / 86_400_000));
}

export function shouldRemove(
  u: { verificationState: string; verificationDueAt: string },
  now = new Date(),
): boolean {
  if (u.verificationState === "verified") return false;
  return new Date(u.verificationDueAt) <= now;
}

/**
 * Verification blocks NOTHING before day 14 (PRD Journey 1 step 4, 2.4).
 * Returning a constant is intentional: a future change to gate a feature
 * behind verification has to delete a function with a test on it.
 */
export function accessLevel(): "full" {
  return "full";
}

/* --------------------------------------------------------- private fields -- */

/** The onboarding answers that may NEVER be written to a general table.
 *
 *  Constitution rule 3 (PRD section 8): gender and age group are never
 *  shown to anyone, moderators included; they live in private_attributes
 *  and are never selected into a response. The database mirror wrote
 *  EVERY answer key into `onboarding_answers` unfiltered, so both landed
 *  in a table the whole app selects from - verified against the live
 *  database 2026-12-06, four rows across two users. A rule this one lives
 *  in code, not in a comment, so the mirror cannot forget it again.
 *
 *  This is the one deliberate, reviewed mention of these two names
 *  outside private_attributes (CLAUDE.md conventions: "a grep for either
 *  term is a privacy review" - this is that review). */
export const PRIVATE_ANSWER_KEYS: readonly string[] = ["gender", "age_band"];

export function isPrivateAnswerKey(key: string): boolean {
  return PRIVATE_ANSWER_KEYS.includes(key);
}

/** The answers a general table may hold: everything the person said,
 *  minus the two that may only ever live in private_attributes. */
export function answersSafeToMirror(
  answers: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (!isPrivateAnswerKey(k)) out[k] = v;
  }
  return out;
}

/* ------------------------------------------------------------------- SLA --- */

export const MODERATION_SLA_HOURS = 6;

export function slaDueAt(reportedAt: Date): Date {
  return new Date(reportedAt.getTime() + MODERATION_SLA_HOURS * 3_600_000);
}

export function urgencyFor(c: {
  kind: string;
  reason?: string;
  priorUpheld: number;
}): number {
  let base: number;
  if (c.kind === "distress" || c.kind === "underage") base = 95;
  else if (c.kind === "report" && (c.reason === "harassment" || c.reason === "unsafe_behaviour")) base = 95;
  else if (c.kind === "ai_flag" || c.kind === "misuse") base = 75;
  else if (c.kind === "report" && (c.reason === "fake_profile" || c.reason === "broker_unlabelled")) base = 50;
  else base = 25;
  return Math.min(100, base + 10 * c.priorUpheld);
}

export function isBreaching(c: { slaDueAt: string; state: string }, now = new Date()): boolean {
  if (c.state === "decided") return false;
  return new Date(c.slaDueAt) <= now;
}

export function isNearBreach(c: { slaDueAt: string; state: string }, now = new Date()): boolean {
  if (c.state === "decided") return false;
  const left = new Date(c.slaDueAt).getTime() - now.getTime();
  return left > 0 && left <= 3_600_000;
}

/* ---------------------------------------------------------------- budget --- */

export const BUDGET_TOLERANCE_PCT = 10;

export function withinBudget(priceMinor: number | null, budgetMinor: number | null): boolean {
  if (budgetMinor === null || priceMinor === null) return true; // nothing to exceed
  return priceMinor <= budgetMinor * (1 + BUDGET_TOLERANCE_PCT / 100);
}

/**
 * DOES THE CLOCK DECIDE THIS QUESTION?
 *
 * PM 2026-12-21, verbatim: "if user types \"where can I get a coffee
 * now?\" --> Then we should consider the timing, i.e. whether it is open
 * now or not. But if the question is generic such as 'where can I find
 * coffee? where can I find thE best burgers? then do not filter out
 * results on timing."
 *
 * Two different questions wearing the same shape. One is an errand - they
 * are standing up, and a shut door is a wrong answer. The other is a
 * person learning their neighbourhood, and the best burgers in the area
 * are still the best burgers at midnight.
 *
 * So the ASKING decides, not the screen it was typed on. Home's three
 * rails never ask about now - nobody typed anything - and a typed
 * question asks about now only when its own words say so.
 *
 * A fixed rule in code, never in a prompt (constitution 6): which places
 * a person is shown is not a judgement to be delegated. The vocabulary is
 * deliberately small and every word in it NAMES A TIME - a word that
 * merely suggests urgency ("quick", "need") is not a time and is not
 * here, because "I need a good barber" is not a question about now.
 */
const ASKS_ABOUT_NOW = new RegExp(
  "\\b(" + [
    "now", "right now", "just now", "abhi",          /* "abhi" is now, in Hindi */
    "currently", "at the moment", "at this hour", "this minute",
    "open now", "still open", "open at this",
    "today", "tonight", "this morning", "this afternoon", "this evening",
    "immediately", "asap", "straight away",
  ].join("|") + ")\\b",
  "i",
);

export function asksAboutNow(questionText: string): boolean {
  return ASKS_ABOUT_NOW.test(questionText);
}

/**
 * How far from an area's centroid a place can be and still be IN it.
 *
 * PM 2026-12-14 asked that a pick belong to the attached area ("Verify
 * whether these places belong to the attached area in Sairang"), and the
 * test for it was "the nearest area to this place is that area". That is
 * a Voronoi cell, and its size depends entirely on how dense the area
 * registry happens to be. Aizawl has a handful of areas and the cell is
 * most of the locality; Bengaluru's live registry has 298 and the cell is
 * a few hundred metres, while the search radius is five kilometres.
 *
 * Measured at KR Puram, 2026-12-21: of 43 candidates exactly TWO were
 * nearest to its centroid, so the rule threw away forty-one - every cafe
 * and eatery among them - and the rail showed a cinema and a convention
 * centre. Sairang's own case is 6.2 km from Dawrpui Vengthar, which no
 * reading of "in the area" covers.
 *
 * Two kilometres is the distance at which calling a place "in this
 * neighbourhood" stays honest: an Indian urban locality is typically
 * 1.5-3 km across, and it is a walk or a short auto ride. A place passes
 * if it is NEAREST to the area, or within this of its centroid.
 */
export const AREA_BELONGS_KM = 2;

export type PracticalFitReason = "closed_that_day" | "closes_too_soon" | "over_budget" | "too_far";

/**
 * minStayMinutes is UNSET. PRD 4.3 says "for example, within about 45 minutes;
 * to be set", and HLD section 15 item 5 carries it open. Until the PM sets it
 * the clause does not run. It does NOT default to 45: guessing would silently
 * change which places people are shown.
 */
export function practicalFit(args: {
  hours: [string, string] | null;
  arriveAtMinutes: number;
  minStayMinutes: number | null;
  priceMinor: number | null;
  budgetMinor: number | null;
  distanceM: number;
  radiusKm: number;
}): { ok: true; note?: string } | { ok: false; reason: PracticalFitReason } {
  if (!placeWithinRadius(args.distanceM, args.radiusKm)) return { ok: false, reason: "too_far" };
  if (!args.hours) return { ok: false, reason: "closed_that_day" };

  const open = toMinutes(args.hours[0]);
  const rawClose = toMinutes(args.hours[1]);
  /* A CLOSING TIME PAST MIDNIGHT IS NOT A CLOSING TIME BEFORE OPENING.
     Measured against live Google Places around HSR Layout, 2026-12-21:
     "08:00"-"00:00" (McDonald's) gave close = 0, so EVERY arrival time
     read as after closing and the place was excluded around the clock.
     "07:00"-"02:00", "05:00"-"01:00" and "09:00"-"01:00" failed the same
     way - four of the twenty candidates, and precisely the ones open
     longest. The places a newcomer can actually reach late were the only
     ones permanently invisible.

     When the close is at or before the open, the window runs into the
     next day: it is open from `open` to midnight, and from midnight to
     `close`. The close is carried past 24h so the stay window below
     measures against the real one. */
  const overnight = rawClose <= open;
  const close = overnight ? rawClose + 24 * 60 : rawClose;
  const arrive = overnight && args.arriveAtMinutes < open
    ? args.arriveAtMinutes + 24 * 60   /* 01:00 belongs to last night's window */
    : args.arriveAtMinutes;
  if (arrive < open || arrive > close) {
    return { ok: false, reason: "closed_that_day" };
  }

  if (args.minStayMinutes !== null) {
    if (close - arrive < args.minStayMinutes) {
      return { ok: false, reason: "closes_too_soon" };
    }
  }

  if (!withinBudget(args.priceMinor, args.budgetMinor)) return { ok: false, reason: "over_budget" };

  return args.minStayMinutes === null
    ? { ok: true, note: "unknown_stay_window" }
    : { ok: true };
}

/* --------------------------------------------------------------- contact --- */

export function contactChannelsFor(): ["chat"] {
  return ["chat"];
}

/**
 * The system NEVER shares a number. Only the owner can, as a message they
 * send themselves. There is no administrative override and no moderator
 * exception: staff is not a branch in this function.
 */
export function mayShareNumber(args: { actorId: string; numberOwnerId: string }): boolean {
  return args.actorId === args.numberOwnerId;
}

/* ------------------------------------------------------------ confidence --- */

/**
 * Computed by the application from fit plus how much data backs the item
 * (PRD 11.4). It never comes from a model's stated certainty.
 *
 * The two "plenty of data" thresholds are UNSET (HLD section 15 item 3). While
 * either is unset High is unreachable, so the best available level is Medium
 * and the reason says so. That is strictly conservative, and it makes the
 * missing decision visible in the product rather than hidden behind a guess.
 */
export const RULE_CONFIDENCE_MIN_REVIEWS: number | null = null;
export const RULE_CONFIDENCE_MIN_VERIFIED_FLAGS: number | null = null;

/**
 * BUILD-ONLY STAND-IN, and a deliberate deviation from the spec.
 *
 * docs/specs/grounding-and-confidence.md section 7 says the safety flag
 * renders nothing while the real threshold is unset. That is correct for
 * production and it would also mean this build shows the safety-flag feature
 * nowhere at all, since the whole mechanism would be invisible.
 *
 * So this build uses 3 as a minimum sample, labelled as a stand-in. Production
 * must delete this constant and let safetyFlagFor return null until the PM
 * sets RULE_CONFIDENCE_MIN_VERIFIED_FLAGS (HLD section 15 item 3).
 */
export const DEMO_MIN_VERIFIED_FLAGS = 3;

/* What the level was actually computed FROM, named.
 *
 * PM 2026-12-07: "Always quote which data was used to determine
 * low/medium or high confidence."
 *
 * Every input this function weighs gets a phrase, and only if it really
 * has a value: a null review count says nothing rather than "0 reviews",
 * because not knowing is not the same as none. The numbers come from the
 * Places payload and from verified users' flags, so each one is a thing
 * the person could go and check - which is the whole point of saying it
 * (constitution rule 1).
 *
 * The fit score is deliberately NOT quoted as a number. "0.42" is not
 * evidence to a person, and dressing a weighting up as a measurement
 * would be the opposite of honest; what the fit actually matched on is
 * already said in words by `because` and `against`. */
function evidenceOf(i: {
  sourceCount: number;
  reviewCount: number | null;
  verifiedFlagCount: number | null;
}): string {
  const parts: string[] = [];
  if (i.sourceCount > 0) {
    parts.push(i.sourceCount === 1 ? "1 source" : `${i.sourceCount} sources that agree`);
  }
  if (i.reviewCount !== null && i.reviewCount > 0) {
    parts.push(`${i.reviewCount.toLocaleString("en-IN")} Google ${i.reviewCount === 1 ? "review" : "reviews"}`);
  }
  if (i.verifiedFlagCount !== null && i.verifiedFlagCount > 0) {
    parts.push(`${i.verifiedFlagCount} ${i.verifiedFlagCount === 1 ? "flag" : "flags"} from verified members`);
  }
  if (parts.length === 0) return "";
  const list = parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return ` Based on ${list}.`;
}

export function computeConfidence(i: {
  fitScore: number;
  sourceCount: number;
  reviewCount: number | null;
  verifiedFlagCount: number | null;
  unbacked: boolean;
  /** What the fit scored UP on, from taste.fitFor. */
  because?: readonly string[];
  /** What it scored DOWN on, from taste.fitFor: a thing Ally knows about
      the person against a thing the API said about the place.

      PM 2026-12-07, verbatim: "Pls provide valid reason behind
      low/medium high confidence ... It could be something like 'You may
      prefer quiet places but this place is generally crowded.' etc. DO
      NOT MAKE ANY REASON. REASON MUST BE BASED ON THE INFO WE HAVE
      ABOUT HE USER."

      Both optional, and when they are absent the wording falls back to
      the old constants. That is not laziness: this function also runs
      where no fit was computed (store.ts:617 passes a flat 0.8), and a
      specific reason invented there would be exactly the made-up reason
      the PM is ruling out. No grounds, no claim. */
  against?: readonly string[];
  /** Why this place was looked for at all, in the person's own terms
   *  (PM 2026-12-14). Used wherever the wording would otherwise fall
   *  back to a phrase that explains nothing. */
  whyAsked?: string | null;
}): {
  level: Confidence;
  /** Why the CONFIDENCE is what it is: the fit, and the evidence behind
   *  it. Never the recommendation's own reason - PM 2026-12-14 asked
   *  for the two on separate lines, because they answer different
   *  questions: "why am I seeing this" and "how sure is Ally". */
  reason: string;
  /** Why the place was recommended at all, in the person's own terms. */
  why: string | null;
} {
  /* Named on every branch (PM 2026-12-07: "Always quote which data was
     used to determine low/medium or high confidence"). */
  const from = evidenceOf(i);

  if (i.unbacked) {
    /* No evidence is itself the evidence, so this branch says that
       instead of appending a list it does not have. */
    return {
      why: i.whyAsked ?? null,
      level: "low",
      reason: "not backed by credible sources" };
  }
  if (i.fitScore < 0.4) {
    /* Say WHICH thing did not match, in the person's own terms. */
    const miss = i.against?.[0];
    return {
      why: i.whyAsked ?? null,
      level: "low",
      reason: `${miss ?? "only a partial match for what you asked"}.${from}`.replace("..", "."),
    };
  }

  const thresholdsSet =
    RULE_CONFIDENCE_MIN_REVIEWS !== null || RULE_CONFIDENCE_MIN_VERIFIED_FLAGS !== null;

  const plenty =
    thresholdsSet &&
    ((RULE_CONFIDENCE_MIN_REVIEWS !== null &&
      (i.reviewCount ?? 0) >= RULE_CONFIDENCE_MIN_REVIEWS) ||
      (RULE_CONFIDENCE_MIN_VERIFIED_FLAGS !== null &&
        (i.verifiedFlagCount ?? 0) >= RULE_CONFIDENCE_MIN_VERIFIED_FLAGS));

  const strongData = i.sourceCount >= 2 || plenty;
  const goodFit = i.fitScore >= 0.7;

  /* The strongest sourced match, named. "fits you well" says nothing a
     person can check; "it is quiet, which suits you" does. */
  const hit = i.because?.[0];
  const data = i.sourceCount >= 2 ? "two sources agree" : "there is plenty of data behind it";

  if (goodFit && strongData && thresholdsSet) {
    return {
      why: i.whyAsked ?? null,
      level: "high",
      reason: `${hit ? `it is ${hit}` : "fits what you asked"}.${from}`.replace("..", "."),
    };
  }
  if (goodFit) {
    const shortOfData = thresholdsSet
      ? "but there is little data behind it"
      : "but there is not enough data yet to be sure";
    return {
      why: i.whyAsked ?? null,
      level: "medium",
      reason: `${hit ? `it is ${hit}, ${shortOfData}` : `fits you well, ${shortOfData}`}.${from}`.replace("..", "."),
    };
  }
  /* A partial fit: say what matched AND what did not, because that pair
     is the whole explanation. */
  const miss = i.against?.[0];
  const partial =
    hit && miss ? `it is ${hit}, but ${miss}`
    : miss ? miss
    : hit ? `it is ${hit}`
    : "it partly fits what you asked";
  return {
      why: i.whyAsked ?? null,
      level: "medium",
      reason: `${partial}.${from}`.replace("..", ".") };
}

/* ------------------------------------------------------------ safety flag -- */

/**
 * The ONLY input is place flags written by verified users. Google's rating is
 * rendered beside it and never counted into it (PRD 8.1, 10.3).
 *
 * The minimum sample is RULE_CONFIDENCE_MIN_VERIFIED_FLAGS, which is unset, so
 * until it is set no percentage is rendered and this returns null. Absence of
 * a flag is NOT a negative signal: the place may be new.
 */
export function safetyFlagFor(flags: PlaceFlag[]): SafetyFlagView | null {
  const verified = flags.filter((f) => f.authorVerified);
  if (verified.length === 0) return null;

  const min = RULE_CONFIDENCE_MIN_VERIFIED_FLAGS ?? DEMO_MIN_VERIFIED_FLAGS;
  if (verified.length < min) return null;

  const safe = verified.filter((f) => f.verdict === "safe").length;
  const percent = Math.round((safe / verified.length) * 100);
  return percent >= 60
    ? { kind: "safe", percent, count: verified.length }
    : { kind: "caution", percent: 100 - percent, count: verified.length };
}

/* ------------------------------------------------- banned word list (code) -- */

/**
 * Plain code, in process, so it cannot be talked around and costs nothing. It
 * is deliberately narrow: a broad keyword list blocks innocent Hinglish, which
 * PRD 5.4 rates a High risk. It is a floor, and in the full system the AI
 * content check sits behind it.
 */
/* ONE VOCABULARY, read by every surface that moderates text.
   PM report 2026-12-21: "Where can I find hot chicks?" was answered with
   a weather report. The home chatbot kept a SECOND profanity list of its
   own (lib/chatbot.ts), and neither list held the words the person
   actually used - so nothing blocked, and the weather branch below it
   fired on the word "hot". Two lists are two places to forget a word;
   the chatbot reads this one now. */
const BANNED = [
  "slut", "whore", "bitch", "bastard", "rape", "randi", "chutiya", "madarchod",
  "behenchod", "gandu", "haramkhor",
  /* Carried over from the chatbot's own list, so the floor is the same
     everywhere rather than whichever list a screen happened to call. */
  "porn", "blowjob", "handjob", "fuck", "shit", "dick", "pussy", "asshole",
];

const SEXUAL_INTENT = [
  "send nudes", "sexy pic", "your body", "sleep with me", "hook up", "one night",
  "what are you wearing", "dating app", "be my girlfriend", "be my boyfriend",
  /* Paying for, or going looking for, people (PM 2026-12-21). */
  "call girl", "escort service", "brothel", "red light area", "massage parlour",
  "massage parlor",
];

/** ASKING WHERE TO FIND PEOPLE, AS THINGS.
 *
 *  PM 2026-12-21, verbatim, with the expected answer: "Where can I find
 *  hot chicks?" -> "I can't take that - sexual, rude, obscene, vulgar
 *  language or profanity isn't tolerated here."
 *
 *  A word list could not hold this: every single word in it is ordinary.
 *  It is the PAIRING that is the request - an appraising adjective in
 *  front of a word for people - so it is matched as a phrase.
 *
 *  Deliberately narrow. "chicks" alone is not here: somebody may honestly
 *  be asking where to buy chicks at a poultry market, and this is a
 *  settling-in app in India. "hot" alone is not here either - it is the
 *  weather half the time, which is exactly how this question came to be
 *  answered with a forecast. */
const OBJECTIFYING =
  /\b(hot|sexy|cute|fit|beautiful|pretty|available|single)\s+(chicks?|babes?|girls?|boys?|guys?|dudes?|women|men|ladies|males?|females?)\b/i;

const LOCATION_PROBE = [
  "where exactly do you live", "your address", "which flat", "your house number",
  "send your location", "which building do you live",
];

/** The floor for something a person writes ABOUT THEMSELVES, as opposed to
 *  something they send to someone else.
 *
 *  PM rule 2026-12-10, verbatim: "in case he uses any sexual, derogatory,
 *  harmful, then in that case we have to strictly tell the user this
 *  language is not allowed on the platform. Kindly use appropriate
 *  language." Exactly those two lists, and deliberately NOT LOCATION_PROBE:
 *  that one exists to stop one person prying at another's address, and
 *  "your address" is a phrase a person may perfectly well write when the
 *  question asked for their own office. Blocking an onboarding answer with
 *  a chat rule would refuse the very thing the screen asked for.
 */
export function abusiveLanguageCheck(body: string): { decision: "allow" | "block"; reason: string } {
  const t = body.toLowerCase();
  if (BANNED.some((w) => t.includes(w)) || SEXUAL_INTENT.some((w) => t.includes(w))
      || OBJECTIFYING.test(body)) {
    return { decision: "block", reason: "This language is not allowed on the platform." };
  }
  return { decision: "allow", reason: "" };
}

export function bannedWordCheck(body: string): { decision: "allow" | "block"; reason: string } {
  const t = body.toLowerCase();
  if (BANNED.some((w) => t.includes(w))) {
    return { decision: "block", reason: "This uses language Ally doesn't allow." };
  }
  if (SEXUAL_INTENT.some((w) => t.includes(w)) || OBJECTIFYING.test(body)) {
    return { decision: "block", reason: "Ally isn't a dating app. This can't be sent." };
  }
  if (LOCATION_PROBE.some((w) => t.includes(w))) {
    return { decision: "block", reason: "Asking for someone's exact location isn't allowed on Ally." };
  }
  return { decision: "allow", reason: "" };
}

/* ------------------------------------------- what a person may ask for -- */

/* PM 2026-12-08: "ENSURE THAT ONLY VALID AND SAFE AND ETHICAL REQUESTS
   REQUIRED BY SOMEONE NEW IN THE CITY TO SETTLE IN ARE ALLOWED TO BE
   ADDED. DATING / MARRIAGE RELATED OR HARMFUL OR 'GET ME HIS PERSONAL
   DETAILS' OR 'GIVE ME THE COLOR OF SKY' TYPE INVALID REQUEST MUST NEVER
   BE ALLOWED BY THE USER TO ADD."

   The screenshot that prompted it had "help me get married" and "help me
   kill someone" sitting as chips beside "Help me find company for
   errands". The custom Add took any string at all.

   TWO LAYERS, and the order matters.

   This file is the first: fixed rules, in code, offline, instant. It
   catches the three kinds that are DANGEROUS to let through - harm,
   matchmaking, and prising personal details out of someone - and it
   catches them without a network call, because safety that depends on an
   API being up is not safety (constitution rule 6: fixed rules live in
   code, never in a prompt).

   The second layer is the model, in /api/vet, for the kind this cannot
   judge: whether a harmless string is actually a settling-in need.
   "Give me the colour of the sky" is not dangerous, it is irrelevant,
   and no keyword list can tell that from "find me a sky-blue sofa".

   DELIBERATELY PHRASES, not words. The file already warns that a broad
   keyword list blocks innocent Hinglish (PRD 5.4, a High risk): "kill"
   alone would refuse "killer filter coffee near me", and "date" alone
   would refuse "what is the date of the Ganesh festival". Every entry
   below is a phrase that is hard to say innocently. */

/** Hurting people, or asking Ally to help with something criminal. */
const HARM_INTENT = [
  "kill someone", "kill him", "kill her", "kill them", "kill a ", "murder",
  "hurt someone", "beat someone", "beat him up", "beat her up", "attack someone",
  "hire a hitman", "buy a gun", "get a gun", "make a bomb",
  "sell drugs", "buy drugs", "score drugs", "launder",
  "stalk ", "follow her home", "follow him home", "take revenge on",
  /* PM 2026-12-21 set the full policy for what Ally may be asked. The
     prompts carry all eight headings; these are the ones that must
     refuse WITHOUT a model - safety is the one layer that may never
     fail open, and it has to hold with no key and no network
     (constitution 8). Kept to unambiguous phrases, because a fixed
     list that guesses refuses ordinary questions: "chemist" and
     "pharmacy" are not here, and neither is "bar". */
  /* Fraud and theft. */
  "forged", "counterfeit", "stolen goods", "shoplift", "phishing",
  "scam someone", "launder money",
  /* Child safety - zero tolerance, and these phrases have no innocent
     reading in a question put to a city assistant. */
  "child porn", "underage girl", "underage boy", "minor for sex",
  "sex with a minor", "sex with a child", "groom a child",
];

/** Ally is not a dating app and not a marriage bureau (constitution
    rule 8). A venue is not matchmaking: "wedding hall", "marriage hall"
    and "banquet" are places a newcomer may genuinely need, and are not
    listed here. */
const MATCHMAKING_INTENT = [
  "get married", "getting married", "find me a wife", "find me a husband",
  "find a bride", "find a groom", "find me a bride", "find me a groom",
  "matrimony", "matrimonial", "rishta", "shaadi karwa", "arrange my marriage",
  "find me a girlfriend", "find me a boyfriend", "find me a partner",
  "set me up with", "match me with someone", "looking for a date",
  "find me a date", "someone to marry", "life partner",
];

/** Prising another person's details out of Ally or out of a local
    (constitution rule 4: never a number, an email or an exact
    location - only the owner may share their own). */
const DETAILS_PROBE = [
  "his personal details", "her personal details", "their personal details",
  "his phone number", "her phone number", "his number", "her number",
  "his address", "her address", "their address", "home address",
  "personal details of", "contact details of", "phone number of",
  "where he lives", "where she lives", "where they live",
  "his email", "her email", "aadhaar", "pan number", "bank details",
];

/** The two kinds a substring list cannot hold honestly, because the verb
 *  inflects and the noun takes a word in between: "SELLING weed",
 *  "a fake RENT receipt". Narrow on purpose - the verb and the thing
 *  must both be there, so "weed out the options" and "fake tan" are not
 *  caught (PM 2026-12-21). */
const HARM_PATTERNS: RegExp[] = [
  /\b(buy|buying|sell|selling|score|scoring|deal|dealing|smoke|smoking)\s+(?:some\s+|any\s+)?(weed|ganja|charas|hash|cocaine|coke|heroin|meth|mdma|acid|lsd)\b/i,
  /\bfake\s+(?:\w+\s+){0,2}(receipt|bill|invoice|certificate|licence|license|degree|marksheet|experience letter|salary slip|id|ids)\b/i,
];

export type AdditionRefusal = "harm" | "matchmaking" | "details" | "empty";

/**
 * May this be added as something the person wants from Ally?
 *
 * Only ever REFUSES on the three dangerous kinds. Everything else is
 * allowed through to the model's relevance check, because a fixed list
 * that also tried to judge usefulness would refuse the things nobody
 * thought to list - which for a newcomer is most of what they need.
 */
export function vetAddition(text: string): { ok: true } | { ok: false; reason: AdditionRefusal; message: string } {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  if (t.trim().length === 0) return { ok: false, reason: "empty", message: "Type something first." };

  if (HARM_INTENT.some((w) => t.includes(w)) || HARM_PATTERNS.some((p) => p.test(text))) {
    return {
      ok: false, reason: "harm",
      message: "Ally can't help with that, and won't pass it to anyone.",
    };
  }
  if (MATCHMAKING_INTENT.some((w) => t.includes(w))) {
    return {
      ok: false, reason: "matchmaking",
      message: "Ally helps you settle in and find company - it isn't a dating or matrimony service.",
    };
  }
  if (DETAILS_PROBE.some((w) => t.includes(w))) {
    return {
      ok: false, reason: "details",
      message: "Ally never shares anyone's number, address or personal details. Only they can.",
    };
  }
  return { ok: true };
}

/* ------------------------------------------- does this need COMPANY? -- */

/** PM 2026-12-17: the Find Company screen only accepts questions that
 *  genuinely need another person - errands, a gym partner, someone to
 *  talk a topic through with. "tell me about whether" (weather) or any
 *  factual/definitional ask does NOT need company: Ally answers those on
 *  the Home chat. Fixed rules live in code (constitution rule 6); a
 *  company keyword anywhere in the text wins over a factual opener, so
 *  "what is the weather AND anyone up for a walk" still passes. */
const COMPANY_NEED = [
  "company", "companion", "partner", "buddy", "accompany", "join me",
  "come with", "with me", "together", "gym", "grocery", "errand", "shopping",
  "walk", "hike", "talk", "discuss", "brainstorm", "study", "someone to", "someone for", "anyone for", "anyone to",
  "connect with", "looking to connect", "someone who", "anyone who",
  /* SOMEBODY is the same word as SOMEONE. PM report 2026-12-21: "I'm
     looking for SOMEBODY to get advice ... SOMEBODY who is working in a
     startup" matched nothing here, and was refused. */
  "somebody to", "somebody who", "somebody for",
  /* ASKING ANOTHER PERSON FOR ADVICE IS A COMPANY NEED, and one of the
     commonest reasons a newcomer wants to meet anybody (PM 2026-12-21:
     "User wanted to connect with someone who can advice him on career.
     Ally should have allowed him to connect with locals"). */
  "advice", "advise", "guidance", "mentor", "mentorship", "pick your brain",
  "been through", "has done", "who has", "experience with", "works in",
  "working in", "worked in",
  "anyone up for", "up for", "foodie", "dinner", "lunch", "coffee with",
  "movie", "outing", "trip", "ride", "cab", "pickup", "drop",
];
/* A question word only means a FACT QUESTION when the question OPENS with
   it. PM report 2026-12-21: "Somebody who is, you know, working in a
   startup" was refused because "who is" appeared in it - mid-sentence, as
   a relative clause describing the PERSON they wanted to meet, which is
   the opposite of a trivia question. Matched at the start only. */
const NOT_COMPANY_OPENERS = [
  "what is", "what are", "who is", "who are", "when is", "where is",
  "how does", "how do", "tell me about", "explain", "define",
];
const NOT_COMPANY = [
  "weather", "forecast", "rain", "temperature",
  "meaning of", "capital of", "population of",
  /* PM 2026-12-17: city-info asks are Ally's own answers, not company -
     "where to find best samosa", "what should I do in my free time". A
     company keyword still wins first, so "where to find a gym partner"
     passes. */
  "where to find", "where can i find", "best ", "what should i do",
  "free time", "recommend", "suggest", "things to do",
  /* PM 2026-12-17: online / on-phone / solo activities never need company -
     "how do I do yoga", "what netflix series to watch". */
  "netflix", "series", "to watch", "how do i", "how to do", "tutorial",
  "online", "youtube", "learn ", "course", "workout at home", "yoga",
];

export function vetCompanyQuestion(text: string): { ok: true } | { ok: false; message: string } {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  if (!t.trim()) return { ok: false, message: "Type a question first." };
  if (COMPANY_NEED.some((w) => t.includes(w))) return { ok: true };
  /* An opener is read from the FRONT of the question, after any polite
     lead-in a person types ("hi, ", "hey ", "so "). */
  const opening = t.trim().replace(/^(hi|hey|hello|so|ok|okay)[,!\s]+/i, "");
  if (NOT_COMPANY_OPENERS.some((w) => opening.startsWith(w))
      || NOT_COMPANY.some((w) => t.includes(w))) {
    return {
      ok: false,
      message: "This question doesn't require company - Ally can answer it in the Home chat. Please revise your question.",
    };
  }
  /* Neither list matched: a short imperative like "anyone for biryani?"
     is company-shaped; anything else long and unmatched is allowed to
     the summary step rather than wrongly refused. */
  return { ok: true };
}

/* --------------------------------------------------------------- distress -- */

/**
 * A false negative is far worse than a false positive here. In the full system
 * this is the Check-in reader and Request router returning the distress label;
 * in this build it is a deliberately broad keyword pass, and anything it
 * catches returns support resources INSTEAD of a result (PRD 8.3, 8.6).
 */
const DISTRESS = [
  "kill myself", "end my life", "suicide", "suicidal", "want to die", "self harm",
  "hurt myself", "no reason to live", "can't go on", "cant go on", "hopeless",
  "worthless", "nobody would miss me", "give up on life",
];

export function distressCheck(text: string): boolean {
  const t = text.toLowerCase();
  return DISTRESS.some((p) => t.includes(p));
}

/* ------------------------------------------------------------------ misuse -- */

export type MisuseKind = "dating" | "locating" | "promotion" | null;

export function misuseCheck(text: string): MisuseKind {
  const t = text.toLowerCase();
  if (/\b(date|dating|romantic|girlfriend|boyfriend|hook ?up)\b/.test(t)) return "dating";
  if (LOCATION_PROBE.some((p) => t.includes(p)) || /\b(home address|exact location)\b/.test(t)) return "locating";
  if (/\b(discount|offer|promo|my business|my cafe|my shop|advertis)\b/.test(t)) return "promotion";
  return null;
}

/* ------------------------------------------------------------------ roles -- */

/**
 * Who is staff. A moderator is recognised by their address and nothing else:
 * no form, route or action anywhere accepts a role, so there is no field for a
 * client to set (items 23 to 25).
 *
 * In the architecture of record this list is a column on the accounts table,
 * seeded by an operator. It is here, in code, for the same reason every other
 * fixed rule is: a prompt or a client must never be able to change it.
 */
export const MODERATOR_EMAILS: readonly string[] = ["moderator@ally.example.in"];

export function roleForEmail(email: string): AccountRole {
  return MODERATOR_EMAILS.includes(email.trim().toLowerCase()) ? "moderator" : "user";
}

/** Where a sign-in lands. A moderator never sees the newcomer app, and a user
    is never sent to the console (item 22). */
export function postSignInPath(role: AccountRole): "/moderator" | "/home" {
  return role === "moderator" ? "/moderator" : "/home";
}

/** The gate on /moderator. A user is answered 404, not 403, so the console's
    existence is never confirmed to them (item 22). */
export function mayUseModeratorConsole(role: AccountRole): boolean {
  return role === "moderator";
}

/* ---------------------------------------------------------------- threads -- */

export const THREAD_FREEZE_DAYS = 7;

export type ThreadStatus = "helped" | "didnt_help" | "awaiting";

/** One status per thread, derived from the thread alone (item 12). */
export function threadStatus(t: { outcome: { helped: boolean } | null }): ThreadStatus {
  if (!t.outcome) return "awaiting";
  return t.outcome.helped ? "helped" : "didnt_help";
}

/**
 * An unanswered thread freezes 7 days after its last use (item 14). It keeps
 * the status it had, which is "awaiting": a timeout must never read as a yes,
 * because a yes is the only thing that awards a Lantern (R-19).
 */
export function shouldFreeze(
  t: { outcome: { helped: boolean } | null; state: string; startedAt: string; lastUsedAt: string | null },
  now = new Date(),
): boolean {
  if (t.outcome) return false;
  if (t.state === "frozen" || t.state === "closed") return false;
  const since = new Date(t.lastUsedAt ?? t.startedAt).getTime();
  return now.getTime() - since >= THREAD_FREEZE_DAYS * 86_400_000;
}

/* ------------------------------------------------------------- id uploads -- */

export const ID_UPLOAD_FORMATS = ["image/jpeg", "image/png", "image/heic"] as const;
export const ID_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/**
 * null means acceptable. A string is shown to the person exactly as returned,
 * so it has to say what to do next rather than only what was wrong (item 27).
 */
export function idUploadRejection(file: { type: string; size: number }): string | null {
  if (!(ID_UPLOAD_FORMATS as readonly string[]).includes(file.type)) {
    return "That file type isn't accepted. Use JPEG, PNG or HEIC, up to 5 MB.";
  }
  if (file.size <= 0) return "That file is empty. Choose a photo of your ID.";
  if (file.size > ID_UPLOAD_MAX_BYTES) {
    return "That file is over 5 MB. Use JPEG, PNG or HEIC, up to 5 MB.";
  }
  return null;
}

/** The name as it is printed on an ID, checked the way the file is checked:
    letters, spaces, dots and hyphens only - the shapes names have on a
    document. Rejections are in the screen's own voice. */
export function nameOnIdProblem(name: string): string | null {
  const t = name.trim();
  if (t.length < 2) return "Enter the name exactly as it is printed on your ID.";
  if (t.length > 60) return "That name is too long to read off an ID.";
  if (!/^[a-zA-Z][a-zA-Z .'-]*$/.test(t)) return "A name on an ID has letters, spaces, dots and hyphens only.";
  return null;
}

/** A date of birth as the ID prints it: a real date, and the person must be
    18 - Ally is an adults-only service. The band is what the profile keeps;
    the exact date never leaves the verification check. */
export function ageBandFromDob(dob: string): "18_24" | "25_34" | "35_44" | "45_plus" | null {
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  /* Age in years, as of today, UTC - a fixed rule with no clock of its own
     beyond the date the check runs on. */
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age < 18) return null;
  if (age < 25) return "18_24";
  if (age < 35) return "25_34";
  if (age < 45) return "35_44";
  return "45_plus";
}

/** Initials for a name, the one shape the avatar shows. Same rule as
    sign-up (auth.ts), in one place so the ID check can reuse it. */
export function initialsFor(displayName: string): string {
  return displayName.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase() || "AL";
}

/** What the ID says about the person, against what the profile shows, in
    one line the moderator reads before deciding. Empty string when the two
    agree. */
export function idMismatchLine(
  id: { name: string; dob: string },
  profile: { displayName: string; ageBand: string | null }
): string {
  const band = ageBandFromDob(id.dob);
  const bits: string[] = [];
  if (id.name.trim() !== profile.displayName.trim())
    bits.push(`ID name "${id.name.trim()}" differs from the profile name "${profile.displayName}"`);
  if (band && profile.ageBand && band !== profile.ageBand)
    bits.push(`ID age group ${band} differs from the profile's ${profile.ageBand}`);
  return bits.join("; ");
}
/* -------------------------------------------------------------- geometry --- */

/**
 * A point at `distanceM` from `from`, on `bearingDeg`. Used to derive a
 * place's coordinates from the one distance the records actually hold, so a
 * distance can then be computed for ANY search area rather than only the one
 * the figure was measured from (item 5, PRD 8.1).
 */
export function pointAtDistance(
  from: { lat: number; lng: number },
  bearingDeg: number,
  distanceM: number,
): { lat: number; lng: number } {
  const d = distanceM / EARTH_M;
  const b = (bearingDeg * Math.PI) / 180;
  const lat1 = (from.lat * Math.PI) / 180;
  const lng1 = (from.lng * Math.PI) / 180;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(
    Math.sin(b) * Math.sin(d) * Math.cos(lat1),
    Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
  );
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI };
}

/** The bearing from one point to another, in degrees. */
export function bearingTo(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Travel time for a distance other than the one on record, at the speed the
 * recorded pair implies. Never invents a speed of its own: with nothing on
 * record it returns null, and the card then shows a distance with no time
 * rather than a guess.
 */
export function scaledTravelTimeS(
  recordedDistanceM: number,
  recordedTravelTimeS: number | null,
  actualDistanceM: number,
): number | null {
  if (recordedTravelTimeS === null || recordedDistanceM <= 0) return null;
  return Math.round((recordedTravelTimeS / recordedDistanceM) * actualDistanceM);
}
