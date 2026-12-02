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

export type QType = "text" | "long" | "choice" | "boolean" | "money" | "tags" | "area" | "time";
export type Answers = Record<string, string>;

export interface Question {
  key: string;
  group: "essential" | "you" | "situation" | "housing" | "private" | "preferences" | "helping";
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
}

export const IS_NEW_YES = "Yes, I'm new here";
export const IS_NEW_NO = "No, I've lived here a while";

const isNew = (a: Answers) => a.is_new === IS_NEW_YES;
const notCovered = (key: string) => (a: Answers) => !coveredBy(a.about_you ?? "", key);

export const ABOUT_YOU_HELP =
  "Whatever you'd tell someone you just met. It helps to cover: what your weekdays look like, how you " +
  "like to spend a weekend, what you'd do with a free evening, whether you're vegetarian, how you take " +
  "your coffee or tea, how easily you talk to new people, and what you're hoping for in this city. " +
  "Anything you cover here, Ally won't ask again.";

export const QUESTIONS: Question[] = [
  /* --- 1. who you are. Mandatory. --- */
  {
    key: "name", group: "essential", mandatory: true,
    prompt: "What should we call you?", type: "text",
  },

  /* --- 2. new or settled. Mandatory, and it branches everything after it. --- */
  {
    key: "is_new", group: "essential", mandatory: true,
    prompt: "Are you new to the city?",
    help: "This changes what Ally does for you. Someone new gets a settle-in plan; someone settled gets asked to help.",
    type: "choice", options: [IS_NEW_YES, IS_NEW_NO],
  },
  {
    key: "moved_from", group: "essential", mandatory: true,
    prompt: "Where did you move from?", type: "text",
    appliesWhen: isNew,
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
        ? ["This week", "Earlier this month", "One to three months ago", "More than three months ago"]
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

  /* --- what you want right now --- */
  {
    key: "looking_for", group: "essential",
    prompt: "What are you looking for right now?",
    help: "In your own words. This is what Ally shows you first, the moment you're done here.",
    type: "long", voice: true,
  },

  /* --- where you are --- */
  {
    key: "has_place", group: "essential",
    prompt: "Have you found a place to stay yet?", type: "choice",
    options: ["Yes", "Not yet", "Staying somewhere temporary"],
    appliesWhen: isNew,
  },
  {
    key: "home_area", group: "essential",
    prompt: "Which area are you staying in?",
    help: "Not sure yet is a real answer. Ally works from your office or college instead.",
    type: "area",
  },
  {
    key: "anchor_address", group: "essential",
    prompt: "Where's your office or college?",
    help: "Ally uses travel time from here, not distance. In Bengaluru those are very different things.",
    type: "area",
  },

  /* --- your move. Only for someone new. --- */
  {
    key: "moved_reason", group: "situation",
    prompt: "Why did you move?", type: "choice",
    options: ["A job", "A transfer", "Studies", "Something else"],
    needsDetailWhen: "Something else",
    detailPrompt: "What brought you here?",
    appliesWhen: isNew,
  },
  {
    key: "stay_length", group: "situation",
    prompt: "Is this long term or short term?",
    help: "A short stay changes the plan: no house hunt, and Ally concentrates on what's near where you're staying.",
    type: "choice", options: ["Long term", "Short term, under four months", "Not sure yet"],
    appliesWhen: isNew,
  },
  {
    key: "moved_with", group: "situation",
    prompt: "Who did you move with?", type: "choice",
    options: ["On my own", "With family", "Family joining later"],
    appliesWhen: isNew,
  },

  /* --- about you. EACH of these is skipped if question 3 covered it. --- */
  {
    key: "weekdays", group: "you",
    prompt: "What do your weekdays look like?", type: "long", voice: true,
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
    prompt: "What are you hoping for in this city?", type: "long", voice: true,
    appliesWhen: notCovered("hopes"),
  },
  {
    key: "meeting_people", group: "you",
    prompt: "How easily do you talk to new people?",
    help: "There's no right answer. Ally uses this to decide whether to introduce you or wait for you to ask.",
    type: "choice",
    // Labels, not a 1-to-5 scale: a number here means nothing to the person
    // answering it.
    options: ["I find it easy", "It depends on the day", "I'd rather be introduced", "I mostly keep to myself"],
    appliesWhen: notCovered("meeting_people"),
  },
  {
    key: "food_veg", group: "you",
    prompt: "Vegetarian, or not?", type: "choice",
    options: ["Vegetarian", "Vegetarian, eggs are fine", "I eat everything", "Rather not say"],
    appliesWhen: notCovered("food_veg"),
  },
  {
    key: "food_drink", group: "you",
    prompt: "Coffee or tea, and how do you take it?", type: "text",
    appliesWhen: notCovered("food_drink"),
  },

  /* --- what never to suggest. A hard filter on every later suggestion. --- */
  {
    key: "absolute_nos", group: "you",
    prompt: "Anything you dislike and would never want Ally to suggest?",
    help: "For example: never a mall, never a crowded bar, never a big ticketed event, never anything that needs booking weeks ahead. Ally will never put these in front of you.",
    type: "tags",
  },

  /* --- housing --- */
  {
    key: "housing_budget", group: "housing",
    prompt: "What's your likely budget for a place?", type: "money",
    appliesWhen: (a) => isNew(a) && a.has_place !== "Yes",
  },

  /* --- private. Shown once, and never to anyone else. --- */
  {
    key: "gender", group: "private",
    prompt: "Gender", type: "choice",
    options: ["Woman", "Man", "Other", "Prefer not to say"],
    help: "Private, never shown. Ally keeps this only so you, or someone else, can ask to hear from women only.",
    privateNote: true,
  },
  {
    key: "age_band", group: "private",
    prompt: "Age group", type: "choice",
    options: ["18 to 24", "25 to 34", "35 to 44", "45 or over"],
    help: "Private, never shown to anyone.",
    privateNote: true,
  },

  /* --- preferences --- */
  {
    key: "usual_spend", group: "preferences",
    prompt: "What do you usually spend on a coffee or a meal out?",
    help: "A default, not a limit. You can change it on any request.",
    type: "money",
  },
  {
    key: "checkin_time", group: "preferences",
    prompt: "When should we check in with you?",
    help: "Skip this and Ally will start at weekends and learn from when you reply.",
    type: "time",
  },
  {
    key: "open_to_people", group: "preferences",
    prompt: "Would you be open to connecting with new people?", type: "boolean",
  },

  /* --- helping --- */
  {
    key: "helper_role", group: "helping",
    prompt: "Would you be open to being reached by newcomers?",
    help: "You can answer for later, once you feel settled. Saying no means you're never surfaced to anyone.",
    type: "choice",
    options: ["Answer questions about my area", "Be company for someone", "Both", "Neither"],
  },
];

/** The questions that apply, in order, for a given set of answers. */
export function applicableFor(a: Answers): Question[] {
  return QUESTIONS.filter((q) => !q.appliesWhen || q.appliesWhen(a));
}

export function questionByKey(key: string): Question | undefined {
  return QUESTIONS.find((q) => q.key === key);
}

export const MANDATORY_KEYS = QUESTIONS.filter((q) => q.mandatory).map((q) => q.key);

export const AREAS = [
  "HSR Layout", "Koramangala", "Indiranagar", "Jayanagar",
  "Marathahalli", "Whitefield", "Not sure yet",
];

export const GROUP_LABEL: Record<Question["group"], string> = {
  essential: "The basics",
  you: "About you",
  situation: "Your move",
  housing: "Finding a place",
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
