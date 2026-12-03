/* ===========================================================================
   The onboarding question catalogue.

   In its own module rather than inside the page, so the flow logic can be
   tested: which questions apply, in what order, for a given set of answers.
   The page only renders it.

   THE SHAPE OF THIS FLOW

   One rich answer early, then everything it already covered is skipped. "Tell
   us something about yourself" sits at question 3, right after Ally knows who
   you are and whether you are new here, and it tells you what to cover. Each
   later question about your week, your food or how you meet people is asked
   ONLY if that answer did not already cover it, so someone who writes a full
   paragraph answers six questions at once and never sees them.

   DIVERGENCE FROM R-03, recorded deliberately

   R-03 says "every question skippable". Five are mandatory here: name, new or
   settled, where you moved from, when you arrived, and tell us about yourself.
   Ally cannot produce one useful suggestion without them — the day count, the
   30/60/90 clock, the plan, every distance rule and the whole personalisation
   layer depend on them. This is a PM decision taken after R-03 was written.
   The PRD and docs/specs/onboarding-and-profile.md both need updating to
   match. The drop-out risk R-03 guards against is carried by keeping the
   mandatory set to five, putting them first, and making the fifth one the
   question that removes the most work later.
   =========================================================================== */

import { coveredBy } from "./coverage.ts";
import { CITY_OPTIONS } from "./cities.ts";

export type QType =
  | "text" | "long" | "choice" | "boolean" | "money" | "tags"
  | "area" | "time" | "city" | "multi" | "place"
  /* A state → city cascade (PM request 2026-12-03): the state is picked
     first, then the city from that state's. What is STORED is the city
     name, exactly as before — the state is a way to reach it, not an
     answer in itself. */
  | "state-city";
export type Answers = Record<string, string>;

export interface Question {
  key: string;
  group: "essential" | "you" | "situation" | "private" | "preferences" | "helping";
  prompt: string;
  help?: string;
  type: QType;
  options?: string[];
  optionsFor?: (a: Answers) => string[];
  voice?: boolean;
  /** Cannot be skipped. See the divergence note above. */
  mandatory?: boolean;
  /** Choosing this option demands a written reason before Next is enabled. */
  needsDetailWhen?: string;
  detailPrompt?: string;
  /** False when an earlier answer makes this question irrelevant. */
  appliesWhen?: (a: Answers) => boolean;
  privateNote?: boolean;
  /** The chips are starting points, and the person's own words go beside
      them: a multi-select question with this flag renders a type-your-own
      box under the chips, and anything typed in joins the selection as it
      is, verbatim — typed answers always win, exactly as the "looking for"
      question always worked. Only for questions where a real answer can
      honestly fall outside the list: cuisines and preferences, languages.
      Never for questions whose options are a contract the app depends on
      (areas, personality types, occupation labels). */
  allowCustom?: boolean;
  /** A hard rule on the answer, in the person's words when it fails. The
      page shows the message and keeps Next disabled until it passes. */
  validate?: (value: string) => string | null;
  /** The prompt can depend on an earlier answer — the office question is
      worded for a student, a homemaker's spouse, or whoever fits. */
  promptFor?: (a: Answers) => string;
  /** Another question's key asked ON THIS SCREEN, above this question:
      two prompts, two answers, one card (PM request 2026-12-03: the
      destination city is asked on the move-from screen, never on a
      screen of its own when a move is being described). The paired
      question keeps its own place in the catalogue: when this question
      is not in the flow (the person is settled, or the reading covered
      the move), the paired question is asked on its own screen, so it
      is never lost and never asked twice. */
  asksAlongside?: string;
}

/** A money answer is whole rupees: digits only, no decimals, no symbols.
    ₹ figures with anything else are refused, so what is stored is a number. */
export const MONEY_RE = /^[1-9]\d{0,6}$/;

export const MONEY_ERROR = "Whole rupees only — numbers, no letters, symbols or decimals.";

/** Personality types, as a person would describe themselves, each with an
    example of what it looks like. Multi-select: one label never fits. */
export const PERSONALITY_TYPES = [
  "Quiet and thoughtful — I need my own space, small groups, real conversations",
  "Social and outgoing — I make friends anywhere, and crowds give me energy",
  "Slow to warm up — I watch first, and join in once I'm comfortable",
  "Introvert with exceptions — I mostly keep to myself, but I do like meeting people",
  "The planner — I like knowing what's next",
  "The spontaneous one — I decide on the way there",
  "The helper — I like being useful to the people around me",
];

/** Eating preferences, multi-select: what someone eats, what they drink,
    and the kinds of food they reach for. */
export const EATING_PREFERENCES = [
  "Veg only",
  "Eggitarian",
  "Chicken and fish, no red meat",
  "Non-veg, red meat too",
  "Coffee lover",
  "Tea lover",
  "Green tea",
  "Black coffee",
  "North Indian",
  "South Indian",
  "American",
  "Mexican",
  "Thai",
  "Continental",
  "Jain food",
];

/** The separator for a multi-select answer in storage. Never ", " — an
    option may itself contain one. */
export const MULTI_SEP = " | ";

export const joinedMulti = (selected: string[]) => selected.join(MULTI_SEP);

export const IS_NEW_YES = "Yes, I'm new here";
export const IS_NEW_NO = "No, I've been living here a while";

const isNew = (a: Answers) => a.is_new === IS_NEW_YES;
const notCovered = (key: string) => (a: Answers) => !coveredBy(a.about_you ?? "", key);

/* ------------------------------------------------- name and place rules --- */

/** Letters only — no digits, no symbols. Spaces between words are fine,
    because names are more than one word; a trailing space is not. */
export const NAME_RE = /^[A-Za-z]+(?:[ ][A-Za-z]+)*$/;

export const NAME_ERROR = "Please enter a valid name — letters only, no numbers or symbols.";

/** Where people move from: the city and state, picked from a list so the
    name of the place is one Ally can actually validate and show. In the
    shipped product this list is served by the Places API; here it is fixed,
    with the same contract: what is stored is a real place, spelled one way. */
/** Someone planning a move: they answer onboarding BEFORE the train ride.
 *  The arrival question's "not arrived yet" option — the one answer that
 *  must never become a counted-from date. */
export const NOT_ARRIVED_YET = "Not arrived yet";

export const MOVE_FROM_CITIES: { city: string; state: string }[] = [
  { city: "Mumbai", state: "Maharashtra" },
  { city: "Pune", state: "Maharashtra" },
  { city: "Nagpur", state: "Maharashtra" },
  { city: "Nashik", state: "Maharashtra" },
  { city: "Delhi", state: "Delhi" },
  { city: "Gurugram", state: "Haryana" },
  { city: "Noida", state: "Uttar Pradesh" },
  { city: "Lucknow", state: "Uttar Pradesh" },
  { city: "Kanpur", state: "Uttar Pradesh" },
  { city: "Varanasi", state: "Uttar Pradesh" },
  { city: "Agra", state: "Uttar Pradesh" },
  { city: "Jaipur", state: "Rajasthan" },
  { city: "Udaipur", state: "Rajasthan" },
  { city: "Jodhpur", state: "Rajasthan" },
  { city: "Kolkata", state: "West Bengal" },
  { city: "Chennai", state: "Tamil Nadu" },
  { city: "Coimbatore", state: "Tamil Nadu" },
  { city: "Madurai", state: "Tamil Nadu" },
  { city: "Hyderabad", state: "Telangana" },
  { city: "Warangal", state: "Telangana" },
  { city: "Visakhapatnam", state: "Andhra Pradesh" },
  { city: "Vijayawada", state: "Andhra Pradesh" },
  { city: "Kochi", state: "Kerala" },
  { city: "Thiruvananthapuram", state: "Kerala" },
  { city: "Kozhikode", state: "Kerala" },
  { city: "Mangaluru", state: "Karnataka" },
  { city: "Mysuru", state: "Karnataka" },
  { city: "Hubballi", state: "Karnataka" },
  { city: "Ahmedabad", state: "Gujarat" },
  { city: "Surat", state: "Gujarat" },
  { city: "Vadodara", state: "Gujarat" },
  { city: "Rajkot", state: "Gujarat" },
  { city: "Indore", state: "Madhya Pradesh" },
  { city: "Bhopal", state: "Madhya Pradesh" },
  { city: "Jabalpur", state: "Madhya Pradesh" },
  { city: "Patna", state: "Bihar" },
  { city: "Bhagalpur", state: "Bihar" },
  { city: "Ranchi", state: "Jharkhand" },
  { city: "Jamshedpur", state: "Jharkhand" },
  { city: "Bhubaneswar", state: "Odisha" },
  { city: "Cuttack", state: "Odisha" },
  { city: "Guwahati", state: "Assam" },
  { city: "Shillong", state: "Meghalaya" },
  { city: "Dehradun", state: "Uttarakhand" },
  { city: "Chandigarh", state: "Chandigarh" },
  { city: "Ludhiana", state: "Punjab" },
  { city: "Amritsar", state: "Punjab" },
  { city: "Jammu", state: "Jammu and Kashmir" },
  { city: "Srinagar", state: "Jammu and Kashmir" },
  { city: "Shimla", state: "Himachal Pradesh" },
  { city: "Raipur", state: "Chhattisgarh" },
  { city: "Goa", state: "Goa" },
];

/** "Pune, Maharashtra" — the one stored shape for a place of origin. */
export const cityState = (c: { city: string; state: string }) => `${c.city}, ${c.state}`;

export const MOVE_FROM_OPTIONS = MOVE_FROM_CITIES.map(cityState);

/** The states in that list, in the list's order, never twice — the first
    dropdown of a place question. */
export const MOVE_FROM_STATES = [...new Set(MOVE_FROM_CITIES.map((c) => c.state))];

/** The cities of one state, for the second dropdown. */
export const citiesInState = (state: string): string[] =>
  MOVE_FROM_CITIES.filter((c) => c.state === state).map((c) => c.city);

export const MOVE_FROM_ERROR = "Pick your city and state from the list.";

/* ------------------------------------- the topic chips on question three --- */

/** What "tell us something about yourself" wants covered, as tappable
    prompts instead of a paragraph of subtext nobody reads. Each chip drops
    a starter into the answer box; whatever it covers, Ally won't ask again.
    The list matches what the Profile tab shows back AND the whole-person
    question set: weekdays, weekends, free time, food, drink, how you meet
    people, what you want from the city — and who you are: languages,
    single or married, what you do, your work, your passions, why you moved,
    what you'd never want suggested, how to address you, meeting people
    through Ally, and where you're from. Every coverage key has a chip, or
    nobody asks for the topic (a unit test pins this). */
export const ABOUT_YOU_CHIPS: { key: string; label: string; seed: string }[] = [
  { key: "weekdays", label: "My weekdays", seed: "Weekdays, I usually " },
  { key: "weekends", label: "Weekends", seed: "Weekends, I like to " },
  { key: "free_time", label: "A free evening", seed: "A free evening for me is " },
  { key: "food_veg", label: "Food", seed: "Food: I'm " },
  { key: "food_drink", seed: "Coffee or tea: ", label: "Coffee or tea" },
  { key: "meeting_people", label: "Meeting people", seed: "With new people, I " },
  { key: "hopes", label: "What I want here", seed: "What I'm hoping for here: " },
  /* Who you are: the whole-person set (2026-12-03). Say it here and the
     question is never asked again — the deterministic read (clarify.ts)
     pins the stored value from the text. */
  { key: "languages", label: "Languages I speak", seed: "I speak " },
  { key: "marital_status", label: "Single or married", seed: "Single or married: I'm " },
  { key: "occupation", label: "What I do", seed: "What I do: I'm a " },
  { key: "profession", label: "My work", seed: "Work-wise, " },
  { key: "passion", label: "Passion and hobbies", seed: "I'm passionate about " },
  { key: "moved_reason", label: "Why I moved", seed: "I moved here because " },
  { key: "absolute_nos", label: "What I dislike", seed: "What I strictly dislike: " },
  { key: "gender", label: "How to address me", seed: "I'm a " },
  { key: "open_to_meet", label: "Open to meeting", seed: "Meeting people through Ally (for outings, not dating): " },
  { key: "native_place", label: "Where I'm from", seed: "I'm originally from " },
  /* These two feed the "only if not provided prior" rule: say them here
     and the place questions never appear. */
  { key: "housing", label: "My place", seed: "About a place: " },
  { key: "where_you_live", label: "Where I'm staying", seed: "I'm staying in " },
  /* Where the day happens — a different thing from where they live, and a
     question of its own if the chips don't say it. */
  { key: "where_you_work", label: "My office or college", seed: "My office or college is in " },
];

/* ------------------------------- what Ally suggests for "looking for" ----- */

/** What are you looking for from Ally? HIGH-LEVEL THEMES, not a list of
    places (PM request 2026-12-03). The old chips enumerated a tiny slice
    of the world (a quiet cafe, a gym, good food) - a person who needed
    wifi, a medical store or a grocery run fit none of them, and no
    derived list can ever be complete. Themes cover the ground: setup,
    nearby places, what's happening, company. The specific ask always
    belongs to the person's own words (typed below) or the ask screen. */
export const LOOKING_FOR_THEMES: string[] = [
  "Help me set up - house, wifi, the basics",
  "Help me know the places nearby",
  "Help me know what's happening around",
  "Help me find company for errands",
];

/** Languages offered. Profile stores these, so the options match what the
    Profile tab shows back. */
export const LANGUAGES = [
  "English", "Hindi", "Kannada", "Tamil", "Telugu", "Malayalam",
  "Marathi", "Bengali", "Gujarati", "Punjabi", "Urdu", "Odia",
];

export const ABOUT_YOU_HELP =
  "Whatever you'd tell someone you just met. Tap a chip below if you're stuck — " +
  "anything you cover here, Ally won't ask again.";

export const AREAS = [
  "HSR Layout", "Koramangala", "Indiranagar", "Jayanagar",
  "Marathahalli", "Whitefield", "Not sure yet",
];

export const QUESTIONS: Question[] = [
  /* --- 1. who you are. Mandatory. --- */
  {
    key: "name", group: "essential", mandatory: true,
    prompt: "What is your name?",
    type: "text",
    validate: (v) => (NAME_RE.test(v.trim()) ? null : NAME_ERROR),
  },
  /* The destination city. Any city (PM scope 2026-12-03) — this is the
     question the whole app reads: the areas registry, the map, the prose
     and the company search all take the city from here, never from a
     constant. Someone planning a move answers it before they land.
     For a NEWCOMER it is asked on the same screen as "Where did you move
     from?" (moved_from.asksAlongside) — a move is one story, told once.
     On its own screen it is shown only when the move-from question is
     not in the flow, so a settled local still answers it here. */
  {
    key: "city", group: "essential", mandatory: true,
    prompt: "Which city are you setting up in?",
    help: "Ally curates for this city — its areas, its places, its people. If you haven't moved yet, pick where you're headed. Pick your state first, then your city.",
    /* A cascade, not a flat list (PM request 2026-12-03): there can be
       many cities, so the state is chosen first and only that state's
       cities are offered. `options` stays for validation and tests —
       what is stored is still a registry city name. */
    type: "state-city",
    options: CITY_OPTIONS,
  },

  /* --- 2. new or settled. Mandatory, and it branches everything after it. --- */
  {
    key: "is_new", group: "essential", mandatory: true,
    prompt: "Are you new to the city?",
    help: "It helps Ally devise a plan suited to your need.",
    type: "choice", options: [IS_NEW_YES, IS_NEW_NO],
  },
  {
    key: "moved_from", group: "essential", mandatory: true,
    prompt: "Where did you move from?",
    /* The destination city rides on this screen (PM request 2026-12-03):
       one card asks where you are headed and where you came from, the
       two ends of the same move. */
    asksAlongside: "city",
    help: "Start typing your city — pick the city and state from the list.",
    type: "city",
    appliesWhen: isNew,
    validate: (v) => (MOVE_FROM_OPTIONS.includes(v.trim()) ? null : MOVE_FROM_ERROR),
  },
  {
    key: "arrived_on", group: "essential", mandatory: true,
    prompt: "When did you arrive?",
    help: "Ally counts your first 90 days from here.",
    type: "choice",
    // Asked of everyone, but "this week" is a strange option for someone who
    // has lived here for years.
    optionsFor: (a) =>
      isNew(a)
        ? [NOT_ARRIVED_YET, "This week", "Earlier this month", "One to three months ago", "More than three months ago"]
        : ["Within the last year", "One to three years ago", "Three to five years ago", "More than five years ago"],
  },

  /* --- 3. the rich answer. Mandatory, and everything it covers is skipped
         below, so answering it well is the shortest path through the rest. --- */
  {
    key: "about_you", group: "you", mandatory: true,
    prompt: "Tell us something about yourself",
    help: ABOUT_YOU_HELP,
    type: "long", voice: true,
  },

  /* --- what you want right now. Mandatory: it is the first thing Ally
         shows on Home, so an empty answer there is a broken promise. The
         chips are derived from what the person just told Ally; their own
         words or voice always win over a chip. --- */
  {
    key: "looking_for", group: "essential", mandatory: true,
    prompt: "What are you looking for from Ally?",
    help: "Pick the themes that fit - you can always ask for anything specific, or type it below. This is what Ally shows you first, the moment you're done here.",
    type: "multi", allowCustom: true,
    // The four themes, one row each. The person's own words sit beside
    // them, and the specific asks arrive on the ask screen.
    optionsFor: () => LOOKING_FOR_THEMES,
  },

  /* --- where you are. Asked ONLY if the rich answer did not already say:
         "I've found a flat in Koramangala" in question 3 answers both at once. --- */
  {
    key: "has_place", group: "essential",
    prompt: "Have you found a place to stay yet?", type: "choice",
    options: ["Yes", "Not yet", "Staying somewhere temporary"],
    appliesWhen: (a) => isNew(a) && !coveredBy(a.about_you ?? "", "housing"),
  },
  {
    /* Several areas can be in the running, especially when they haven't
       found a place yet — so this is a multi-select, worded for where they
       are in the hunt. */
    key: "home_area", group: "essential",
    prompt: "What areas are you planning to stay at?",
    help: "Pick as many as you're considering. Not sure yet is a real answer — Ally works from your office or college instead.",
    type: "multi", options: AREAS,
    promptFor: (a) => (a.has_place === "Yes" ? "Which area are you staying in?" : "What areas are you planning to stay at?"),
    appliesWhen: (a) => !coveredBy(a.about_you ?? "", "where_you_live"),
  },

  /* --- their move, in the order a person tells it: what brought them,
         how long they're here, who came with them — and only then where
         their day happens. --- */
  {
    key: "moved_reason", group: "situation",
    prompt: "Which of these best describes you?", type: "choice",
    options: ["I moved for a job", "I moved for my studies", "I'm here on a staycation or travelling", "I'm a homemaker, not working right now", "Something else"],
    needsDetailWhen: "Something else",
    detailPrompt: "Tell us what describes you",
    appliesWhen: (a) => isNew(a) && !coveredBy(a.about_you ?? "", "moved_reason"),
  },
  {
    key: "stay_length", group: "situation",
    prompt: "Is your stay in the city long term or short term?",
    help: "A short stay changes the plan: no house hunt, and Ally concentrates on what's near where you're staying.",
    type: "choice", options: ["Long term", "Short term, under four months", "Not sure yet"],
    appliesWhen: isNew,
  },
  {
    key: "moved_with", group: "situation",
    prompt: "Did you move alone or with company?", type: "choice",
    options: ["On my own", "With family", "With friends", "Family joining later"],
    appliesWhen: isNew,
  },

  /* --- where their day happens, worded for WHO they said they are: a
         student's college, a homemaker's spouse's office — and never asked
         of someone just visiting. --- */
  {
    key: "anchor_address", group: "essential",
    prompt: "Where's your office or college?",
    help: "Ally uses travel time from here, not distance. In Bengaluru those are very different things.",
    type: "area",
    promptFor: (a) =>
      a.moved_reason === "I'm a homemaker, not working right now"
        ? (a.moved_with === "With family" || a.moved_with === "Family joining later"
            ? "Where does your family head to work or college?"
            : "Where does your day usually happen?")
        : a.moved_reason === "I moved for my studies"
          ? "Where's your college?"
          : a.moved_reason === "I moved for a job"
            ? "Where's your office?"
            : "Where does your day usually happen?",
    /* Skipped only when the answer actually says where the day happens —
        an office, a college, a campus. Where they LIVE is a different
        question, and saying it must never swallow this one. */
    appliesWhen: (a) =>
      isNew(a) &&
      a.moved_reason !== "I'm here on a staycation or travelling" &&
      !coveredBy(a.about_you ?? "", "where_you_work"),
  },

  /* --- about you. EACH of these is skipped if question 3 covered it. --- */
  {
    key: "weekdays", group: "you",
    prompt: "What does your typical weekday look like?", type: "long", voice: true,
    appliesWhen: notCovered("weekdays"),
  },
  {
    key: "weekends", group: "you",
    prompt: "How do you like to spend a weekend?", type: "long", voice: true,
    appliesWhen: notCovered("weekends"),
  },
  {
    key: "free_time", group: "you",
    prompt: "What would you do with a free evening?", type: "long", voice: true,
    appliesWhen: notCovered("free_time"),
  },
  {
    key: "hopes", group: "you",
    prompt: "What will make your stay comfortable, pleasant and memorable?", type: "long", voice: true,
    appliesWhen: notCovered("hopes"),
  },

  /* --- more of who they are, matching what Profile and Settings store:
         languages, marital status, occupation, the work itself, passion.
         EACH is skipped if the rich answer covered it — the chips on
         question 3 ask for these by name, and the deterministic read
         (clarify.ts) pins the stored value out of the text. --- */
  {
    key: "languages", group: "you",
    prompt: "Which languages do you speak? Pick all that fit.",
    type: "multi", options: LANGUAGES,
    allowCustom: true,
    help: "Pick from the list and type anything else you speak — Ally keeps your words.",
    appliesWhen: notCovered("languages"),
  },
  {
    key: "marital_status", group: "you",
    prompt: "Single or married?", type: "choice",
    options: ["Single", "Married", "Prefer not to say"],
    appliesWhen: notCovered("marital_status"),
  },
  {
    key: "occupation", group: "you",
    prompt: "Which of these describe you? Pick all that fit.",
    type: "multi",
    options: ["Student", "Working professional", "Homemaker", "Freelancer", "Currently not working", "Retired"],
    appliesWhen: notCovered("occupation"),
  },
  {
    key: "profession", group: "you",
    prompt: "And what exactly do you do?",
    help: "For example: I work as a product manager.",
    type: "text",
    /* Only meaningful for someone who said they work; a student's college
       is asked separately, and a homemaker has already said it. The rich
       answer can answer it directly ("I work as a product manager"), which
       both pins the value and skips this. */
    appliesWhen: (a) =>
      !coveredBy(a.about_you ?? "", "profession") &&
      /Working professional|Freelancer/.test(a.occupation ?? ""),
  },
  {
    /* The one Profile row onboarding never asked (the 2026-12-03 request):
       home, before here. A Profile FIELD, so it is picked, not typed — a
       state dropdown, then a city dropdown from the same validated list
       "Where did you move from?" uses. What is stored is one shape:
       "Lucknow, Uttar Pradesh". */
    key: "native_place", group: "you",
    prompt: "What is your native place?",
    help: "Home, before here. Pick the state, then the city.",
    type: "place",
    validate: (v) => (MOVE_FROM_OPTIONS.includes(v.trim()) ? null : MOVE_FROM_ERROR),
    appliesWhen: notCovered("native_place"),
  },
  {
    key: "passion", group: "you",
    prompt: "What are you passionate about? What do you do for fun?",
    help: "Hobbies, side projects, the thing you lose track of time doing.",
    type: "long", voice: true,
    appliesWhen: notCovered("passion"),
  },
  {
    key: "meeting_people", group: "you",
    prompt: "Which of these sound like you? Pick as many as fit.",
    help: "There's no wrong mix. Ally uses this to decide whether to introduce you or wait for you to ask.",
    // Personality types with an example each, multi-select: one label never
    // fits a whole person.
    type: "multi", options: PERSONALITY_TYPES,
    appliesWhen: notCovered("meeting_people"),
  },
  {
    key: "food_veg", group: "you",
    prompt: "Tell us about your eating preferences — pick all that fit.",
    type: "multi", options: EATING_PREFERENCES,
    allowCustom: true,
    help: "Anything you eat that isn't here, type it in below — Ally keeps your words.",
    appliesWhen: notCovered("food_veg"),
  },
  {
    key: "food_drink", group: "you",
    prompt: "Coffee or tea, and how do you take it?", type: "text",
    help: "For example: filter coffee, chai, green tea, black coffee, or none of it.",
    appliesWhen: notCovered("food_drink"),
  },

  /* --- what never to suggest. A hard filter on every later suggestion. --- */
  {
    key: "absolute_nos", group: "you",
    prompt: "Anything you dislike and would never want Ally to suggest?",
    help: "For example: never a mall, never a crowded bar, never a big ticketed event, never anything that needs booking weeks ahead. Ally will never put these in front of you.",
    type: "tags",
    appliesWhen: notCovered("absolute_nos"),
  },

  /* --- private. Shown once, and never to anyone else. --- */
  {
    key: "gender", group: "private",
    prompt: "How should we address you?", type: "choice",
    options: ["Woman", "Man", "Other", "Prefer not to say"],
    help: "Ally keeps this for matching only. It reaches your summaries only if your own words say it.",
    privateNote: true,
    appliesWhen: notCovered("gender"),
  },
  {
    key: "age_band", group: "private",
    prompt: "Which age group do you fall in?", type: "choice",
    options: ["18 to 24", "25 to 34", "35 to 44", "45 or over"],
    help: "Private, never shown to anyone.",
    privateNote: true,
  },

  /* --- preferences --- */
  {
    key: "spend_max", group: "preferences",
    prompt: "What is the most you'd spend at a time on food, coffee or a meal out?",
    help: "For example: ₹150 for a coffee, ₹400 for a meal, ₹1,500 for a nice dinner. A default, not a limit.",
    type: "money",
    validate: (v) => (MONEY_RE.test(v.trim().replace(/[,\s]/g, "")) ? null : MONEY_ERROR),
  },
  {
    key: "open_to_meet", group: "preferences",
    prompt: "Are you open to finding company for everyday things — shopping, a coffee, an event?",
    help: "Ally only ever introduces people who said yes, and only based on your preference here. This is not a dating app. Your preference is private.",
    type: "choice",
    /* Gender preference ONLY (2026-12-03). Occupation, student status and
       the like are deliberately absent: matching reads those from the
       profile, so this question never re-asks what the profile already
       owns. "Open to both" is the default yes for anyone with no gender
       preference. */
    options: ["Yes, preferably women", "Yes, preferably men", "Yes, open to both", "Not right now"],
    appliesWhen: notCovered("open_to_meet"),
  },
  {
    key: "checkin_ok", group: "preferences",
    prompt: "Will you be OK if we check with you via WhatsApp or email to get your feedback on our suggestions, to remind you of a scheduled plan, or to know how you are doing in general?",
    help: "Say no and everything stays in the app. You can change this any time on Settings.",
    type: "choice",
    options: ["Yes, that's fine", "Only on WhatsApp", "Only on email", "No, in the app only"],
  },
  /* --- helping. Asked ONLY of someone who said they've been living here
         a while: a newcomer on day two has nothing to be reached about. --- */
  {
    key: "helper_role", group: "helping",
    prompt: "Would you be open to being reached by newcomers?",
    help: "You can answer for later, once you feel settled. Saying no means you're never surfaced to anyone.",
    type: "choice",
    options: ["Answer questions about my area", "Be company for someone", "Both", "Neither"],
    appliesWhen: (a) => !isNew(a),
  },
];

/** The questions that apply, in order, for a given set of answers. */
export function applicableFor(a: Answers): Question[] {
  return QUESTIONS.filter((q) => !q.appliesWhen || q.appliesWhen(a));
}

/** The screens the person actually walks (PM request 2026-12-03): the
    applicable questions minus the reading's skips, minus any question
    another question asks on its own screen (moved_from asks the
    destination city). A paired question returns to its own screen the
    moment its host leaves the flow — a settled local, or a move the
    reading covered — so it is never lost and never asked twice. */
export function screenFlow(a: Answers, skip: Record<string, boolean> = {}): Question[] {
  const inFlow = applicableFor(a).filter((x) => !skip[x.key]);
  const pairedAway = new Set(
    inFlow.filter((x) => x.asksAlongside).map((x) => x.asksAlongside!)
  );
  return inFlow.filter((x) => !pairedAway.has(x.key));
}

export function questionByKey(key: string): Question | undefined {
  return QUESTIONS.find((q) => q.key === key);
}

export const MANDATORY_KEYS = QUESTIONS.filter((q) => q.mandatory).map((q) => q.key);

export const GROUP_LABEL: Record<Question["group"], string> = {
  essential: "The basics",
  you: "About you",
  situation: "Your move",
  private: "Private",
  preferences: "How Ally reaches you",
  helping: "Helping others",
};

/* A stand-in transcript per question, so the mic demonstrates the real
   interaction: text you can edit before it is sent. */
export const SAMPLE_SPEECH: Record<string, string> = {
  about_you:
    "I moved here for work and I'm still finding my feet. Weekdays are busy, mostly office and the gym " +
    "early. Weekends I like a quiet café where I can read, nothing crowded. I'm not vegetarian but I " +
    "don't eat much meat. Filter coffee, no sugar. I'm fairly introverted, I'd rather be invited than " +
    "make the first move. I'm hoping to find a couple of regular places and maybe one friend here.",
  looking_for: "Somewhere quiet to read this Saturday, and a gym I can get to before eight.",
  weekdays: "Office until about seven, gym before work if I can manage it.",
  weekends: "Slow mornings, a café where I can read, maybe a walk.",
  free_time: "Usually a book, or a walk if the weather holds.",
  hopes: "A few places that feel like mine, and one or two people to call.",
  default: "I moved here for work and I'm still finding my feet.",
};
