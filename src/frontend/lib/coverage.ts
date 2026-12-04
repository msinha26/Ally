/* ===========================================================================
   Onboarding coverage: what "tell us something about yourself" already said.

   Question 3 asks for one rich answer and tells the person what to cover. Each
   later question about their week, their food or how they meet people is then
   asked ONLY if that answer did not already cover it. Someone who writes a
   full paragraph answers six questions at once and never sees them.

   In the shipped product this is the Profile builder call extracting fields
   from the person's own words (docs/specs/ai-calls.md section 4). Here it is a
   deterministic keyword pass, which makes the behaviour visible and testable
   without a model, and keeps the same contract: a question is never asked
   twice.

   The bias is deliberately towards ASKING. A missed match costs one extra
   question; a false match loses information Ally then never has.
   =========================================================================== */

export const COVERS: Record<string, RegExp> = {
  weekdays:
    /\b(weekday|week day|work ?day|office|routine|monday|9 to 5|nine to five|commute|shift)s?\b/i,
  weekends:
    /\b(weekend|saturday|sunday|sat|sun)s?\b/i,
  free_time:
    /\b(free time|free evening|spare time|evening|unwind|downtime|hobby|hobbies|after work)s?\b/i,
  hopes:
    /\b(hope|hoping|looking forward|i want to|i'd like to|wish|aiming|goal)s?\b/i,
  /* PM report 2026-12-04 ('User had selected many other food options in
     the later question which was NEVER CAPTURED'): "i eat everything" is
     GONE from this regex. It covered the eating question while the
     deterministic read pins NOTHING from it (a stance was never named -
     a unit test pins eatingIn("I eat everything") as empty), so the
     question was skipped and the value silently lost: the review said
     only "Food-wise, you love biryani." and the person's food options
     never existed. The coverage contract (above) is that anything this
     regex matches must pin a stored label, or the question must be
     asked - "I eat everything" asks. */
  food_veg:
    /\b(vegetarian|vegan|non-?veg(etarian)?|eggitarian|eggetarian|jain food|i eat meat|meat eater|eggs are fine)\b/i,
  food_drink:
    /\b(coffee|tea|chai|filter coffee|espresso|cappuccino|latte|green tea|black coffee|herbal tea)\b/i,
  // "introverted" must match as well as "introvert": a trailing \b after the
  // bare stem fails on the inflected form, which is the one people write.
  meeting_people:
    /\b(introvert(ed)?|extrovert(ed)?|ambivert|shy|outgoing|reserved|sociable|anti-?social|keep to myself|make friends|meet(ing)? (new )?people|talk(ing)? to (new )?people|homebody|planner|spontaneous)\b/i,
  /* Where they live and whether they have a place: if question 3 already
     said "I found a flat in Koramangala", asking again is exactly the
     "never ask twice" failure this module exists to prevent. */
  housing:
    /\b(apartment|flat|1bhk|bhk|pg|hostel|co-?living|rent(ing)?|lease|airbnb|hotel|homestay|found a place|staying at|staying with)\b/i,
  where_you_live:
    /\b(stay|staying|live|living|rent|renting)\w*[^.!?]{0,40}?\b(in|at)\b/i,
  /* where_you_work (PM rule 2026-12-04, "This question makes no sense.
     Pls remove"): the topic is retired WITH its question - the anchor
     question is gone from the flow, so no coverage topic guards it and
     no skip notice reports it. A volunteered day-place still pins via
     anchorIn in clarify.ts, coverage or not. */
  /* The whole-person topics (the 2026-12-03 PM request): each is a wired
     question in the catalogue, and each can now be covered in the rich
     answer too — the chips on question 3 ask for them by name. The regexes
     stay deliberately tight, because COVERED here means the question that
     asks it is about to be skipped: the deterministic read in clarify.ts
     must be able to pin the stored value from anything these match (or,
     for the looser ones, the /api/clarify model review may ask about it —
     PM rule 2026-12-04: no deterministic follow-up, ever). */
  languages:
    /\bi speak\b|\blanguages?\b/i,
  marital_status:
    /\b(single|unmarried|married|divorced|widowed|my (wife|husband|spouse))\b/i,
  occupation:
    /\b(student|studying|working professional|homemaker|housewife|househusband|freelanc(?:e|er|ing)|not working|between jobs|retired|i work (as|at|in))\b/i,
  /* The chip starter completes as "What I do: I'm a content writer"
     (PM report 2026-12-03: she said exactly that and was STILL asked
     "And what exactly do you do?"). The chip's shape counts, anchored
     to the starter so a bare "I'm a vegetarian" elsewhere never says
     a work; and the article is required, so "What I do: I don't know
     yet" does NOT cover - the question is asked then, honestly. */
  profession:
    /\bi work as\b|\bmy (job|role|work) is\b|\bwhat i do:\s*i(?:'m| am)?\s+an?\s+\w/i,
  passion:
    /\bpassionate about\b|\bhobb(?:y|ies)\b/i,
  moved_reason:
    /\bmoved (here )?(for|because)\b|\btransferred\b|\bnew job\b/i,
  /* PM report 2026-12-04: "Why is this question prompted? User already
     specified in a previous question that the user is moving because her
     husband shifted due to work" - the person SAID who is coming (a
     spouse's transfer means the spouse is coming too), yet "Who are you
     planning to move to the city with?" was asked next. The company
     question can be covered by the same rich answer that covers the
     reason. Tight on purpose: a bare "husband" alone is a marital claim,
     not a moving claim - the spouse must be tied to the move (with my
     husband, husband's transfer/posting, moving alone, with friends). */
  moved_with:
    /\bwith my (husband|wife|spouse|family|partner|parents)\b|\b(moving|moved|shifting|shifted|relocating|came) (with|alone)\b|\bwith (my )?friends\b|\b(husband|wife|spouse)\b[^.!?]{0,40}\b(transfer|transferred|posting|posted|shift|shifted|job|work)\b|\bon my own\b|\bfamily (will join|joins? later|joining later)\b/i,
  absolute_nos:
    /\bi (hate|dislike|can'?t stand|never want)\b|\bstrictly no\b/i,
  gender:
    /\bi'?m (a )?(woman|man|girl|guy|female|male)\b/i,
  /* PM report 2026-12-03: "I can go out with women" said the thing
     plainly, yet the question asked again - the rule only knew the
     "open to meet" phrasings. Going out with people IS meeting them. */
  open_to_meet:
    /\bopen to (meet|meeting)\b|\b(looking|hoping|happy|would like|would love) to meet\b|\b(?:can|could|happy|willing|able|love|like|want|wanting|open) (?:to )?go out with\b|\bgo out with (?:people|women|men|someone|anyone|friends)\b/i,
  native_place:
    /\bnative place\b|\boriginally from\b|\bmy hometown\b|\bi'?m from\b/i,
};

/** What Ally calls each topic when it reports having skipped the question. */
export const COVERAGE_LABEL: Record<string, string> = {
  weekdays: "your weekdays",
  weekends: "your weekends",
  free_time: "what you do with a free evening",
  hopes: "what would make your stay good",
  food_veg: "what you eat",
  food_drink: "coffee or tea",
  meeting_people: "how you meet people",
  housing: "whether you have a place",
  where_you_live: "where you're staying",
  languages: "the languages you speak",
  marital_status: "single or married",
  occupation: "what you do",
  profession: "your work",
  passion: "what you're passionate about",
  moved_reason: "why you moved",
  moved_with: "who you're moving with",
  absolute_nos: "what you'd never want suggested",
  gender: "how to address you",
  open_to_meet: "meeting people through Ally",
  native_place: "your native place",
};

export function coveredBy(aboutYou: string, key: string): boolean {
  const re = COVERS[key];
  if (!re || !aboutYou.trim()) return false;
  return re.test(aboutYou);
}

/** Every topic a given answer covers, in catalogue order. */
export function coveredTopics(aboutYou: string): string[] {
  return Object.keys(COVERS).filter((k) => coveredBy(aboutYou, k));
}

/** Joins a list the way a person would say it. */
export function listSentence(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
