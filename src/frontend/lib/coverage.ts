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
  food_veg:
    /\b(vegetarian|vegan|non-?veg(etarian)?|eggitarian|eggetarian|jain food|i eat meat|meat eater|i eat everything|eggs are fine)\b/i,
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
