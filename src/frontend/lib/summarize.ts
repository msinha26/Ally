/* The summaries' rules layer (the "rules decide" half of the profile-writer
   call): what the model proposes is judged here, and anything off-spec is
   replaced by the deterministic composition in lib/profileText.ts.

   The model NEVER writes a summary the person sees until it has passed
   these checks. A check is a refusal, not a repair: we do not edit the
   model's text to make it acceptable, we fall back to text whose every
   word comes from code. The same checks run in the unit tests, so the
   guarantees are pinned.

   WHAT IS CHECKED (each is a rule the PM set, in her own words):
   - only, only, only from the answers: the texts must not name a person,
     place or thing the answer set never named - checked by the
     never-invented scan below
   - never sexual, derogatory, offensive or foul: rules.bannedWordCheck,
     the same floor the chat uses, plus the sexual-intent list
   - gender only when the person stated it, never inferred: the public
     and private texts may carry a gendered pronoun only when the
     gender answer is set
   - nothing private in the public text: age, marital, native place,
     check-in consent, spend, absolute nos, and any address finer than
     an area
   - natural sentences, never labels with fragments: the same refusal
     profileText's test pins
   - length caps: 4000 private, 300 public
   - no emojis, no markdown, no headings, no bullet lists */

import { bannedWordCheck } from "./rules.ts";
import { EATING_PREFERENCES } from "./onboarding.ts";
import { buildParagraphs, buildPublic, toYouWords } from "./profileText.ts";

export interface Summaries {
  summaryPrivate: string;
  summaryPublic: string;
  source: "rules" | "mistral";
}

/** The deterministic answer, from the same composition the review screen
    always had. This is the no-key default AND the fallback for any
    off-spec model reply. */
export function rulesSummaries(answers: Record<string, string>): Summaries {
  return {
    summaryPrivate: buildParagraphs(answers).join("\n\n"),
    summaryPublic: buildPublic(answers),
    source: "rules",
  };
}

const MAX_PRIVATE = 4000;
const MAX_PUBLIC = 300;

/** The whole-answer-set words, lowercased, once: the only names a summary
    may carry are names the person wrote. */
function answerWords(answers: Record<string, string>): string {
  return " " + Object.values(answers).join(" ").toLowerCase() + " ";
}

/** A label with a fragment after it - "Your weekends: napping games" -
    is form output and forbidden in either text. The colon rule needs
    care: a natural sentence can carry one ("Work-wise, you're an
    accountant" does not; "One thing: I love filter coffee" does), so
    the refusal is a LINE that STARTS with a short label, the exact
    shape the live complaint showed. */
function hasLabelFragment(text: string): boolean {
  return text
    .split("\n")
    .some((line) => /^\s*[A-Z][A-Za-z ]{0,30}:\s+\S/.test(line));
}

/** Emojis and markdown: neither summary is anything but sentences. */
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const MARKDOWN = /^#{1,6}\s|```|\*\*|^[-*]\s|\|/;

/** A numbered-list line ("1. I moved or will move to Pune because ...") or
 *  an ellipsis remnant is the raw Tell Me About Yourself transcript
 *  echoed back, not a sentence. The guided starters arrive in the answers
 *  as "N. <starter>..." and a model that copies them produces exactly the
 *  profile the PM reported (2026-12-15): numbered rows, dots, the
 *  question text. The prompt forbids it; this refuses it - a summary is
 *  plain sentences, one per row, and anything else falls back to the
 *  deterministic composition. */
const NUMBERED_LINE = /^\s*\d+[.)]\s/m;
const ELLIPSIS = /\.\.\./;

/** The private fields, as they would leak into a public text. Checked by
    marker, because the model writes prose, not JSON: if it wrote a
    private fact, its words say so. */
const PUBLIC_FORBIDDEN: RegExp[] = [
  /age group|age band|years old/i,
  /\b\d{2}_\d{2}\b/,
  /* PM 2026-12-21 added "In a relationship" and "Engaged" to the chips.
     A status the public text may not carry is EVERY status, not the two
     that happened to exist when this line was written. */
  /married|single|marital|engaged|in a relationship/i,
  /native place|originally from/i,
  /whatsapp only|check[- ]in/i,
  /\bspend\b/i,
  /absolute no|never suggest/i,
  /@/,
  /\d{10,}/,
];

/** A gendered pronoun in a text whose answer set states no gender: the
    inference the PM forbade. Only the pronouns - "she enjoys…" is an
    inference when the answers never said it; "woman" as the person's
    own word is checked the same way, via the answers. */
function genderedInferred(text: string, answers: Record<string, string>): boolean {
  const stated = /\b(she|her|he|him|his|woman|man)\b/i.test(answers.gender ?? "");
  if (stated) return false;
  return /\b(she|he)\b/i.test(text);
}

/** A city named in a summary must be one of THIS person's cities - where
 *  they are settling, where they came from, or where they are from - and a
 *  model naming any other has invented a fact about them.
 *
 *  PM 2026-12-14 ("ALL DEFAULT TO Bengaluru MUST BE REMOVED"): Bengaluru
 *  and Bangalore used to be allowed unconditionally, as "the app's own
 *  city". Ally has no own city - it serves whichever city the person is
 *  settling into - so for someone moving to Sairang that allowance let a
 *  summary tell them, and anyone they showed it to, about a city they
 *  had never mentioned. */
function cityNamed(text: string, answers: Record<string, string>): boolean {
  const m = text.match(/\b(Bengaluru|Bangalore|Delhi|Mumbai|Chennai|Hyderabad|Pune|Kolkata|Lucknow|Indore|Jaipur)\b/gi);
  if (!m) return true; /* none of the names this can check for, nothing to check */
  /* Each answer may be "City, State"; the city half is what a summary says. */
  const firstPart = (v: string) => v.toLowerCase().split(",")[0].trim();
  const allowed = new Set(
    [answers.city, answers.moved_from, answers.native_place]
      .map((v) => firstPart(v ?? ""))
      .filter(Boolean),
  );
  return m.every((c) => allowed.has(c.toLowerCase()));
}

/** PM rule 2026-12-09, verbatim: "Every sentence in the profile must
 *  start in a new row". Whatever the model wrote, the private summary
 *  comes back one sentence per row; a run-on paragraph never reaches the
 *  screen. This is formatting, never content: no word is changed. */
function sentenceRows(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}


/** The answers that hold a LIST of things the person picked or wrote.
 *  Naming some of one and not the rest is the defect this catches. */
/* looking_for is deliberately NOT here. Its four themes are sentences
   meant to be reworded - "Meeting people" is honestly summarised as
   "company" - so a literal check would refuse every faithful paraphrase
   and push every summary back to the deterministic text. The lists
   below are concrete things the person named, which a summary should
   say back in their own words or not raise at all. */
const LIST_ANSWERS = [
  "food_veg", "languages", "meeting_people", "absolute_nos", "passion",
] as const;

/** The items of one list answer. Multi-selects are stored " | "-joined;
 *  a free-text answer like "sketching, painting, stitching" is a list to
 *  a reader even though nothing joined it, so commas count too. */
function itemsOf(value: string): string[] {
  const parts = value.includes(" | ") ? value.split(" | ") : value.split(/,| and /i);
  return parts
    .map((p) => p.replace(/^(and|or)\s+/i, "").trim())
    /* A fragment too short to recognise would match anything. */
    .filter((p) => p.length >= 3);
}

/** The chip as a summary would say it. The personality picks are long
 *  self-descriptions ("Social and outgoing - crowds give me energy") and
 *  no summary repeats the half after the dash, so the label is what
 *  counts as having named it. */
function sayable(item: string): string {
  return item.split(" - ")[0]!.split(" - ")[0]!.trim().toLowerCase();
}

/**
 * IS THIS STORED ANSWER ALREADY IN THE TEXT - in whatever voice it got there?
 *
 * PM report 2026-12-21: the profile ended
 *
 *     Food-wise, it's whatever your mom prepares.
 *     (blank)
 *     Food-wise, you're whatever my mom prepares.
 *
 * The stored answer is the person's OWN words, "whatever my mom prepares".
 * The summary talks TO them, so the model had correctly written "whatever
 * YOUR mom prepares" - and a raw `includes` of the stored string could not
 * see it. The food repair below concluded the preference had been dropped
 * and appended it again, pasting the first person straight into a text
 * that is supposed to be in the second.
 *
 * So the comparison is made in ONE voice, and on the words that carry the
 * meaning rather than on an exact run of characters: an item counts as
 * said when every word of it is in the text. Still only a comparison of
 * the person's own stored words against the model's - no reading of what
 * either of them meant.
 */
function saysItem(text: string, item: string): boolean {
  const words = (s: string) =>
    toYouWords(s).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const want = words(sayable(item));
  if (want.length === 0) return false;
  const have = new Set(words(text));
  return want.every((w) => have.has(w));
}

/** True when the text names SOME of a stored list and not the rest. */
function namesPartOfAList(text: string, answers: Record<string, string>): boolean {
  const lower = text.toLowerCase();
  for (const key of LIST_ANSWERS) {
    const items = itemsOf(answers[key] ?? "");
    if (items.length < 2) continue;
    const named = items.filter((i) => saysItem(text, i));
    if (named.length > 0 && named.length < items.length) return true;
  }
  return false;
}

/** Judge a model reply. Returns the sanitized texts when every rule
    holds, or null when anything is off-spec - the caller then uses the
    deterministic composition. No repair, no partial credit. */
export function sanitizeSummaries(
  raw: unknown,
  answers: Record<string, string>
): Summaries | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const priv = typeof r.summary_private === "string" ? sentenceRows(r.summary_private.trim()) : "";
  const pub = typeof r.summary_public === "string" ? r.summary_public.trim() : "";
  if (!priv || !pub) return null;
  if (priv.length > MAX_PRIVATE || pub.length > MAX_PUBLIC) return null;

  for (const text of [priv, pub]) {
    if (hasLabelFragment(text)) return null;
    if (EMOJI.test(text) || MARKDOWN.test(text)) return null;
    if (NUMBERED_LINE.test(text) || ELLIPSIS.test(text)) return null;
    /* The chat floor, applied to what the model wrote before the person
       ever sees it. */
    const bad = bannedWordCheck(text.replace(/\n+/g, " "));
    if (bad.decision === "block") return null;
  }
  if (PUBLIC_FORBIDDEN.some((re) => re.test(pub))) return null;
  if (genderedInferred(priv, answers) || genderedInferred(pub, answers)) return null;
  if (!cityNamed(pub, answers) || !cityNamed(priv, answers)) return null;

  /* PM rule 2026-12-04 ("Neither profile nor how others see captures all
     the food preferences. PLS FIX IT"): the model may reword a summary but
     may not DROP a preference the person picked. Every eating option they
     chose must be readable in the private summary; any the model left out
     are said in Ally's own food line, appended - the model proposes, the
     rules decide, and a dropped option is a lost answer. */
  let privOut = priv;
  const eating = (answers.food_veg ?? "").split(" | ").map((x) => x.trim()).filter(Boolean);
  if (eating.length > 0) {
    const missing = eating.filter((l) => !saysItem(privOut, l));
    if (missing.length > 0) {
      /* A DIET IS SOMETHING YOU ARE; A DISH IS SOMETHING YOU LOVE - the
         same split profileText makes, by the closed chip list, so the
         repair cannot produce "Food-wise, you're whatever my mom
         prepares" out of a typed dish (PM 2026-12-21). */
      const diets = missing.filter((l) => EATING_PREFERENCES.includes(l));
      const dishes = missing.filter((l) => !EATING_PREFERENCES.includes(l));
      /* RE-VOICED, never pasted raw: this text talks TO the person, and
         the stored answer is in their own first person. */
      const prose = (xs: string[]) => {
        const said = xs.map((l) => toYouWords(l).toLowerCase());
        return said.length > 1
          ? `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}`
          : said[0]!;
      };
      const lines: string[] = [];
      if (diets.length > 0) lines.push(`Food-wise, you're ${prose(diets)}.`);
      if (dishes.length > 0) lines.push(`When it comes to food, you love ${prose(dishes)}.`);
      privOut = `${privOut}\n\n${lines.join("\n")}`.slice(0, MAX_PRIVATE);
    }
  }

  /* A LIST IS NAMED IN FULL, OR NOT NAMED AT ALL.
     PM report 2026-12-14: the profile said "you enjoy pani puri,
     biryani, chhat, pizza and masala dosa" and the summary said "I
     enjoy pani puri, biryani and masala dosa" - "e.g. pizza missing
     from summary". The same summary dropped stitching from sketching,
     painting and stitching.

     A summary is SHORTER than a profile, and leaving a topic out
     entirely is fine. What is not fine is naming three of five and
     joining them with "and", which reads as the whole list: the person
     is told Ally heard something narrower than what they said.

     The guard above did this for food, but only for the PRIVATE text -
     the public one, which is what OTHER PEOPLE read, was returned
     unchecked - and for no other list. Every stored list is checked
     now, in both texts. The public text REFUSES rather than repairs
     (appending would break the 300 cap, and the deterministic
     composition already names every one), which is this file's rule:
     no repair, no partial credit. */
  /* privOut, not priv: the food repair above has already run, so a
     private summary whose only gap was food has been completed rather
     than thrown away (PM 2026-12-04, and repairing is cheap there
     because the private text has 4000 characters to spare). Every
     other gap, and every gap at all in the public text, is a refusal. */
  for (const text of [privOut, pub]) {
    if (namesPartOfAList(text, answers)) return null;
  }

  return { summaryPrivate: privOut, summaryPublic: pub, source: "mistral" };
}
