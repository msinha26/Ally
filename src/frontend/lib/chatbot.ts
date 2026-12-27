/* ---------------------------------------------------------------------------
   lib/chatbot.ts - the home-page chatbot's constitutional guardrails.

   The chatbot answers ONLY questions about the city the person moved to (or is
   planning to move to), known from onboarding. Everything else is refused
   politely, in its own category:

     - objectionable language (sexual, rude, obscene, vulgar, profanity) is
       not tolerated - the person is told upfront;
     - personal ID details (PAN, Aadhaar, voter ID, …) are never accepted;
     - no images or multimedia - the input is text only;
     - questions about any OTHER city are refused;
     - companionship / dating questions (people to meet, drinks, …) are
       refused too: the chat never sends the person to the locals.
   Every refusal for a non-city question is ONE sentence: "I am sorry. I can
   respond to questions pertaining to {city} only."
   --------------------------------------------------------------------------- */

import * as rules from "./rules.ts";

export type ChatbotVerdict =
  | { ok: true }
  | {
      ok: false;
      kind: "language" | "pii" | "city" | "companionship" | "inappropriate" | "garbage";
      message: string;
    };

/* The chatbot's OWN extras, on top of the shared floor in rules.ts.
   PM 2026-12-21: this list used to be the whole of the chatbot's
   moderation, and it held neither "hot chicks" nor anything that would
   catch it - so the question reached the weather branch below and came
   back with a forecast. rules.bannedWordCheck is the floor now (one
   vocabulary, constitution 6); these are the words the floor does not
   carry because they only ever appear in text somebody TYPES, never in
   the profile text the floor also guards. */
const PROFANITY = [
  "sex", "nude", "nudes", "hoe",
];

const PII_TERMS = ["aadhaar", "aadhar", "pan card", "pan number", "voter id", "passport number", "bank account"];
const PII_PATTERNS = [
  /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/,          // Aadhaar-shaped 12 digits
  /\b[A-Z]{5}\d{4}[A-Z]\b/,                  // PAN-shaped
];

/* TWO DIFFERENT THINGS, pulled apart on PM 2026-12-20.
 
   DATING is inappropriate and is refused as such - Ally is not a dating
   app (constitution 8), and "I can only answer questions about {city}"
   is a scope answer to a safety question.
 
   WANTING TO TALK TO PEOPLE HERE is a real need with a real home in the
   product: Find Company, in My Queries. It used to get the same flat
   city-only sentence, which told somebody their need was off-topic while
   Ally's whole second half exists to serve it.
 
   PM 2026-12-17's rule still holds in the case it was written for: an
   unanswerable CITY question is never palmed off with "ask the locals".
   Signposting an explicit request to meet people is not that. */
const DATING = /\b(dating|a date|date night|romantic|girlfriend|boyfriend|boy friend|girl friend|hook ?up|matrimony|marry me)\b/i;
const CONNECT = /\b(meet\s?(new\s?)?people|people to meet|hang\s?out|for drinks?|beer|companion|company|make friends?|friend|buddy|where.*people.*(meet|drinks?)|like-minded|connect with (people|locals|others|someone))\b/i;

export const LANGUAGE_NOTICE =
  "Please keep it courteous: sexual, rude, obscene, vulgar language or profanity is not tolerated here. " +
  "Don't share ID details (PAN, Aadhaar, voter ID) - and no images or multimedia, text only.";

/* PM 2026-12-17: the home-page chat answers ONLY questions pertaining to
   the settle-in city. Anything else - another city, dating or meeting
   people, personal questions - gets this ONE sentence, and the bot never
   sends the person to the locals for it. */
export function cityOnlyMessage(cityName: string): string {
  return `I am sorry. I can respond to questions pertaining to ${cityName} only.`;
}

/** The shared guardrails' refusal shape, with the category named. Used for
 *  anything inappropriate - violence, sexual content, danger, crime, fraud,
 *  profanity, abuse, dating - so such a question is never answered, never
 *  lectured about and never repeated back (PM 2026-12-20). */
export function inappropriateMessage(category: string): string {
  return `I am sorry but questions pertains to ${category}. Pls ask another question.`;
}

/** PM 2026-12-20: "If user says he wants to connect with people in the city
 *  to ask few questions, inform the user to go to Find Company section in
 *  the My Queries tab." The chat does not ask locals itself; it says where
 *  the person can. */
export function findCompanyMessage(cityName: string): string {
  return `I answer questions about ${cityName} myself. To put a question to people who live here, `
    + "use Find Company in the Queries tab - that's where Ally asks locals for you.";
}

export const FALLBACK =
  "I'm sorry, I don't have a reliable answer for that right now.";


/* The sentence Ally says when it cannot understand - the SAME one the other
   three free-text boxes use (companyVet, localNeedVet, placeAskVet), so one
   app speaks with one voice. Exported because the chat screen says it too:
   see asksNothing below. */
export const COULD_NOT_UNDERSTAND =
  "Sorry, I could not understand what you typed. Please re-type your question again.";

/** Text that asks NOTHING: a placeholder word on its own, or a run of
 *  characters with no vowel and no meaning.
 *
 *  PM 2026-12-27: "there is no message shown to user saying that AI could
 *  not understand what the user typed. All user saw is 'AI is thinking'."
 *  This decision costs no network and takes about 3ms - but it was reached
 *  only on the server, so the refusal appeared only after the whole round
 *  trip (the awaited writes, then /home re-rendering). The chat screen
 *  calls THIS function to show the refusal at once. Exported rather than
 *  copied: the rule has one definition, and the server still writes the
 *  authoritative message.
 *
 *  Deliberately narrow, because a short message is usually a real question
 *  ("rent?", "gyms nearby", "where to eat"). Anything longer, or carrying a
 *  question mark or a question word, goes through as before and the AI's own
 *  judgement applies. */
export function asksNothing(text: string): boolean {
  const bare = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim();
  const words = bare ? bare.split(/\s+/) : [];
  const PLACEHOLDERS = new Set([
    "test", "testing", "test123", "hello", "hi", "hey", "hmm", "ok", "okay",
    "asdf", "asdfgh", "qwerty", "abc", "abcd", "xyz", "blah", "foo", "bar",
  ]);
  const gibberish = (w: string) =>
    w.length >= 6 && !/[aeiou]/.test(w) && /^[a-z]+$/.test(w);
  return words.length > 0
    && words.length <= 2
    && !/\?/.test(text)
    && !/\b(what|where|when|who|why|how|which|is|are|can|do|does|any|near|best|good)\b/i.test(text)
    && words.every((w) => PLACEHOLDERS.has(w) || gibberish(w));
}

/** Vet one chatbot question against the constitution. */
export function vetChatbotQuestion(
  text: string,
  cityName: string,
  otherCityNames: string[],
): ChatbotVerdict {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  if (t.trim().length === 0) return { ok: false, kind: "language", message: "Type a question first." };

  /* PM 2026-12-27: she typed "test" - no question, no comment - and Ally
     answered with a confident recommendation about outdoor dance
     activities. The other three free-text boxes all have a garbage gate
     (companyVet, localNeedVet, placeAskVet); the chatbot had none, so
     anything at all went to a web search and a model.

     Deliberately narrow, because a short message is usually a real
     question ("rent?", "gyms nearby", "where to eat"). What is refused is
     text that asks NOTHING: a placeholder word on its own, or a run of
     characters with no vowel and no meaning. Anything longer, or carrying
     a question mark or a question word, goes through as before and the
     AI's own judgement applies. */
  if (asksNothing(text)) {
    return { ok: false, kind: "garbage", message: COULD_NOT_UNDERSTAND };
  }

  /* HARM, CRIME, FRAUD, DRUGS AND CHILD SAFETY, in code, before any
     model is reached (PM 2026-12-21's policy; constitution 8 - safety
     may never fail open). The prompt carries all eight headings and
     judges intent; this holds the unambiguous ones with no key and no
     network. Its own category, because "sexual, rude, obscene" is the
     wrong sentence for somebody asking where to buy a gun. */
  const harm = rules.vetAddition(text);
  if (harm.ok === false && harm.reason === "harm") {
    return { ok: false, kind: "inappropriate", message: inappropriateMessage("danger") };
  }
  /* THE SHARED FLOOR FIRST, then this screen's own extras. Both give the
     same sentence - which list caught it is Ally's business, not the
     person's. */
  if (rules.bannedWordCheck(text).decision === "block" || PROFANITY.some((w) => t.includes(w))) {
    return {
      ok: false, kind: "language",
      message: "I can't take that - sexual, rude, obscene, vulgar language or profanity isn't tolerated here. Ask about " + cityName + " and I'll help.",
    };
  }
  if (PII_TERMS.some((w) => t.includes(w)) || PII_PATTERNS.some((p) => p.test(text))) {
    return {
      ok: false, kind: "pii",
      message: "Please don't share personal ID details (PAN, Aadhaar, voter ID or similar) here - they're never needed to answer a city question.",
    };
  }
  const other = otherCityNames.find((c) => c && t.includes(c.toLowerCase()));
  if (other) {
    /* Not the settle-in city: the one city-only sentence, no locals. */
    return { ok: false, kind: "city", message: cityOnlyMessage(cityName) };
  }
  if (DATING.test(text)) {
    /* Not a scope problem - a safety one. Ally is not a dating app. */
    return { ok: false, kind: "inappropriate", message: inappropriateMessage("dating") };
  }
  if (CONNECT.test(text)) {
    /* A real need, and it has a home: Find Company, in My Queries. */
    return { ok: false, kind: "companionship", message: findCompanyMessage(cityName) };
  }
  return { ok: true };
}
