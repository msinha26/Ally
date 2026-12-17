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

export type ChatbotVerdict =
  | { ok: true }
  | { ok: false; kind: "language" | "pii" | "city" | "companionship"; message: string };

const PROFANITY = [
  "sex", "porn", "nude", "nudes", "blowjob", "handjob", "fuck", "fucking", "shit",
  "bitch", "bastard", "slut", "whore", "dick", "pussy", "asshole", "hoe",
];

const PII_TERMS = ["aadhaar", "aadhar", "pan card", "pan number", "voter id", "passport number", "bank account"];
const PII_PATTERNS = [
  /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/,          // Aadhaar-shaped 12 digits
  /\b[A-Z]{5}\d{4}[A-Z]\b/,                  // PAN-shaped
];

const COMPANIONSHIP = /\b(meet\s?(new\s?)?people|people to meet|hang\s?out|for drinks?|beer|companion|company|make friends?|friend|buddy|dating|a date|date night|romantic|girlfriend|boyfriend|boy friend|girl friend|where.*people.*(meet|drinks?)|like-minded)\b/i;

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

export const FALLBACK =
  "I'm sorry, I don't have a reliable answer for that right now.";

/** Vet one chatbot question against the constitution. */
export function vetChatbotQuestion(
  text: string,
  cityName: string,
  otherCityNames: string[],
): ChatbotVerdict {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  if (t.trim().length === 0) return { ok: false, kind: "language", message: "Type a question first." };

  if (PROFANITY.some((w) => t.includes(w))) {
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
  if (COMPANIONSHIP.test(text)) {
    /* Dating / meeting people is not a city question either - the same
       city-only sentence, never a redirect to the locals' chat. */
    return { ok: false, kind: "companionship", message: cityOnlyMessage(cityName) };
  }
  return { ok: true };
}
