import { correctSpelling } from "./spelling.ts";
import { EATING_PREFERENCES, possessiveOther } from "./onboarding.ts";

/* The profile text: the answers, turned into the two summaries the review
   screen shows (and only ever natural sentences - see the note below).

   In its own module so a unit test can pin the words: the review screen is
   a client component, and untested words drift. */

/* Turns the answers into the profile in Ally's words.

   In the shipped product this is the Profile builder call (docs/specs/ai-calls.md
   section 4). Here it is deterministic composition, so the review screen shows
   real content without a model. Either way the rule is the same: nothing
   appears that the person did not say, and there is no field for health,
   religion, caste, gender or age.

   BOTH summaries are written as a person speaks: complete sentences, and
   PARAGRAPHS, not one wall of text. The private one talks TO the person
   ("You are…"); the public one is the person's own voice ("I'm…"), because
   that is what a helper reads - the person, in their own words.

   And never a label with a fragment after it. "What you're passionate
   about: talk to people", "Your weekends: napping games" - that is form
   output, not a person; a unit test pins that no summary line is one
   (2026-12-03). The person's own words are kept verbatim inside a real
   sentence; only Ally's scaffolding (a/an, the frame around them) is
   Ally's. */

/** The arrival question's "not arrived yet" option - same string as
    onboarding.ts's NOT_ARRIVED_YET (this module is deliberately import-free;
    a unit test pins the two are equal). */
const NOT_ARRIVED_YET = "Not arrived yet";

const REASON_LINE: Record<string, string> = {
  "I moved for a job": "You're here for a job.",
  "I moved for my spouse's job": "You're here for your spouse's job.",
  /* The chip added 2026-12-14 for a boyfriend's, a parent's or an
     uncle's move. Without a line here it was a chip that stored an
     answer the profile never said back. */
  "I moved because someone close to me moved for work":
    "You're here because someone close to you moved for work.",
  "I moved for my studies": "You're here for your studies.",
  "I'm here on a staycation or travelling": "You're here on a staycation, travelling through.",
  "I'm a homemaker, not working right now": "You're a homemaker, not working right now.",
};

/* The company line, in the tense the arrival sets: "You moved here with
   friends" is a false past for someone who hasn't landed yet (PM report
   2026-12-03). */
const WITH_LINE_ARRIVED: Record<string, string> = {
  "On my own": "You moved here on your own.",
  "With family": "You moved here with your family.",
  "With friends": "You moved here with friends.",
  "Family joining later": "You moved here ahead of your family, who will join you later.",
};
const WITH_LINE_PLANNED: Record<string, string> = {
  "On my own": "You're moving here on your own.",
  "With family": "You're moving here with your family.",
  "With friends": "You're moving here with friends.",
  "Family joining later": "You're moving here ahead of your family, who will join you later.",
};

const STAY_LINE: Record<string, string> = {
  "Long term": "Your stay here is long term.",
  "Short term, under four months": "You're here short term, under four months.",
  "Not sure yet": "You're not sure yet how long you'll stay.",
};

const CHECKIN_LINE: Record<string, string> = {
  "Yes, that's fine": "You're OK with Ally checking in on email, for feedback, reminders and the occasional how-are-you.",
  "Only on email": "You're OK with Ally checking in, but only on email.",
  "No, in the app only": "You'd rather Ally stayed inside the app.",
};

const HELPER_LINE: Record<string, string> = {
  "Answer questions about my area": "You're open to being reached by newcomers who have questions about your area.",
  "Be company for someone": "You're open to being company for someone who's new here.",
  "Both": "You're open to answering questions about your area and to being company for someone.",
  "Neither": "You'd rather not be reached by newcomers for now.",
};


/* The about-you answer arrives in the person's own voice, with the chip
   sentence-starters still in it ("Weekdays, I usually…", "About a place:
   NA"). The private summary talks TO the person ("You are…"), so the raw
   text is re-voiced first (PM request 2026-12-03): every chip starter
   becomes its "you" counterpart, a chip tapped but answered with NA drops
   out entirely, and any leftover first-person token ("I", "my", "me") is
   re-voiced generically. The person's own words are kept verbatim inside
   the sentence; only the scaffolding changes voice. A unit test pins that
   every chip seed in onboarding has an opener here, so a new chip can't
   silently leak "I" into the summary. */
const SEED_TO_YOU: Record<string, string> = {
  "Weekdays, I usually ": "On weekdays, you usually ",
  "Weekends, I like to ": "On weekends, you like to ",
  "A free evening for me is ": "A free evening for you is ",
  "Food: I'm ": "Food-wise, you're ", /* old seed: text stored before 2026-12-03 */
  "Food: I love ": "Food-wise, you love ",
  "Coffee or tea: ": "To drink, ", /* old seed: text stored before 2026-12-03 */
  "Coffee or tea: I am a ": "To drink, you are a ",
  "With new people, I ": "With new people, you ",
  "What I'm hoping for here: ": "What you're hoping for here is ",
  "I speak ": "You speak ",
  "Single or married: I'm ": "You're ",
  "What I do: I'm a ": "You're a ",
  "What I do: I ": "What you do: you ",
  "Work-wise, ": "Work-wise, ",
  "I'm passionate about ": "You're passionate about ", /* old seed: stored before 2026-12-03 */
  "My hobbies and passions: ": "Your hobbies and passions: ",
  "I moved here because ": "You moved here because ",
  "What I strictly dislike: ": "You strictly dislike ",
  "I'm a ": "You're a ",
  "Meeting people through Ally: ": "Meeting people through Ally, ",
  "Meeting people through Ally (for outings, not dating): ": "Meeting people through Ally, ",
  "I'm originally from ": "You're originally from ",
  "About a place: ": "About where you live, you ",
  "About my place: I'm staying in ": "About your place: you're staying in ",
  "I'm staying in ": "You're staying in ",
  "My office or college is in ": "Your office or college is in ",
  "My day is usually in ": "Your day is usually in ",
};

/* A chip answered with nothing: dropped, never shown. */
const NA_ONLY = /^(?:\s*(?:na|n\/?a|none|nothing|nothing yet)[\s.,]*)+$/i;

/* The guided Tell Me About Yourself format (2026-12-13): every starter is
   typed as "N. <starter>..." on its own line, the person's own words after
   the dots. The literal SEED_TO_YOU map cannot see these lines - the
   starter carries the resolved city and the leading number - so each line
   is cleaned against these frames instead: the number goes, the starter
   becomes its "you" frame, the dots go, and the person's words survive
   verbatim inside the sentence. Each entry is [chip key, starter regex,
   you-frame]; the key lets the profile drop a line whose topic a dedicated
   structured field already states (see COVERED_BY below). */
const GUIDED_SEEDS: Array<[string, RegExp, string]> = [
  ["moved_reason", /^I moved or will move to (.+?) because\s*(?:\.\.\.\s*)?/i, "You moved or will move to $1 because "],
  ["moved_with", /^Coming with me \(the people accompanying me\) are\s*(?:\.\.\.\s*)?/i, "You're coming with "],
  ["native_place", /^I'm originally from \(my native place\)\s*(?:\.\.\.\s*)?/i, "You're originally from "],
  ["native_place_likes", /^What I like most about (?:my native place and )?(.+?) is\s*(?:\.\.\.\s*)?/i, "What you like most about your native place is "],
  ["occupation", /^For work, I \(professional, student, homemaker\)\s*(?:\.\.\.\s*)?/i, "For work, you "],
  ["languages", /^I speak \(languages\)\s*(?:\.\.\.\s*)?/i, "You speak "],
  ["marital_status", /^I'm \((?:single or married|single, in a relationship, engaged or married)\)\s*(?:\.\.\.\s*)?/i, "You're "],
  ["housing", /^Right now I live in \(an area in .+?\)\s*(?:\.\.\.\s*)?/i, "Right now you live in "],
  ["weekdays", /^On weekdays I normally\s*(?:\.\.\.\s*)?/i, "On weekdays you normally "],
  ["weekends", /^On weekends I like to\s*(?:\.\.\.\s*)?/i, "On weekends you like to "],
  ["free_time", /^A free evening for me is\s*(?:\.\.\.\s*)?/i, "A free evening for you is "],
  ["food_veg", /^When it comes to food, I love\s*(?:\.\.\.\s*)?/i, "When it comes to food, you love "],
  ["food_drink", /^To drink, I'm more of a\s*(?:\.\.\.\s*)?/i, "To drink, you're more of a "],
  ["passion", /^In my free time I'm into\s*(?:\.\.\.\s*)?/i, "In your free time, you're into "],
  ["absolute_nos", /^What I really don't like is\s*(?:\.\.\.\s*)?/i, "What you really don't like is "],
  ["meeting_people", /^Personality wise, I am\s*(?:\.\.\.\s*)?/i, "Personality-wise, you're "],
  ["open_to_meet", /^I'd be happy to meet \(new people for company, like shopping or advice\)\s*(?:\.\.\.\s*)?/i, "You'd be happy to meet "],
  ["hopes", /^What I'm hoping for from Ally is\s*(?:\.\.\.\s*)?/i, "What you're hoping for from Ally is "],
];

/** A guided-blob line whose topic a dedicated structured answer already
 *  states. When the field exists, its profile sentence says the fact
 *  properly ("You speak Hindi, Gujarati and Punjabi."), and the blob's own
 *  line for the same question is the redundancy - so it is dropped.
 *  native_place_likes has no field of its own and is never covered. */
const COVERED_BY: Record<string, (a: Record<string, string>) => boolean> = {
  moved_reason: (a) => !!a.moved_reason,
  moved_with: (a) => !!a.moved_with,
  native_place: (a) => !!a.native_place,
  occupation: (a) => !!a.occupation || !!a.profession,
  languages: (a) => !!a.languages,
  marital_status: (a) => !!a.marital_status,
  housing: (a) => !!a.has_place || !!a.home_area,
  weekdays: (a) => !!a.weekdays,
  weekends: (a) => !!a.weekends,
  free_time: (a) => !!a.free_time,
  food_veg: (a) => !!a.food_veg,
  food_drink: (a) => !!a.food_drink,
  passion: (a) => !!a.passion,
  absolute_nos: (a) => !!a.absolute_nos,
  meeting_people: (a) => !!a.meeting_people,
  open_to_meet: (a) => !!a.open_to_meet,
  hopes: (a) => !!a.hopes,
};

/* PM 2026-12-23: facts answered only inside the Tell Me About Yourself
   blob used to vanish from the profile - the COVERED_BY filter dropped the
   blob line whenever the structured field existed, and nothing filled the
   field when the person answered only in the blob. Backfill the empty
   fields from the guided blob lines before composing, so the fact has a
   field and the blob line is a true duplicate. */
export function backfillFromBlob(answers: Record<string, string>): Record<string, string> {
  const text = (answers.about_you ?? "").trim();
  if (!text || !/^\s*\d+\.\s*/m.test(text)) return answers;
  const out: Record<string, string> = { ...answers };
  const setIfEmpty = (key: string, val: string) => {
    if (!out[key]?.trim() && val.trim()) out[key] = val.trim();
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*\d+\.\s*/, "");
    for (const [k, re] of GUIDED_SEEDS) {
      const m = line.match(re);
      if (!m) continue;
      const content = line.replace(re, "").replace(/\s+/g, " ").trim();
      if (content && !NA_ONLY.test(content.replace(/[.!?]+$/, ""))) setIfEmpty(k, content);
      /* "What I like most about Bodh Gaya and Batala is ..." names the native
         place even though its own starter was never answered. */
      if (k === "native_place_likes") {
        const place = line.match(/^What I like most about (?:my native place and )?(.+?) is/i);
        if (place) setIfEmpty("native_place", place[1]);
      }
      break;
    }
  }
  return out;
}

/* Generic re-voice for the person's own typed words: first person
   becomes second, inside the sentence. */
function toYouWords(t: string): string {
  /* PM request 2026-12-03: the typed words are echoed back to the person,
     so common typos are corrected first, deterministically (lib/spelling). */
  const revoiced = correctSpelling(t)
    .replace(/\bI'm\b/gi, "you're")
    .replace(/\bI am\b/gi, "you are")
    .replace(/\bI've\b/gi, "you've")
    .replace(/\bI'd\b/gi, "you'd")
    .replace(/\bI'll\b/gi, "you'll")
    .replace(/\bmyself\b/gi, "yourself")
    .replace(/\bmine\b/gi, "yours")
    .replace(/\bmy\b/gi, "your")
    .replace(/\bme\b/gi, "you")
    .replace(/\bI\b/g, "you")
    .replace(/\bI\b/gi, "you")
    /* PM profile report: "you was in a relationship earlier" and the
       double subject "you're you are single" came from the person's own
       typed words echoed back - correct the verb and collapse the
       duplicate subject. */
    .replace(/\byou was\b/gi, "you were")
    .replace(/\byou're you are\b/gi, "you're")
    .replace(/\byou are you are\b/gi, "you're");
  /* "With new people, you am…" - the am/is belonged to the "I" that
     became "you". */
  return revoiced.replace(/\byou (?:am|is)\b/gi, "you are");
}

export interface RevoicedLine { key: string | null; text: string; }

/** The about-you fragments, one per starter line or chained chip, each
 *  re-voiced and sentence-capped. The guided format tags each line with
 *  the chip it answers so the caller can drop covered topics. */
function revoicedLines(text: string): RevoicedLine[] {
  /* Guided format: "N. <starter>..." per line. */
  if (/^\s*\d+\.\s*/m.test(text)) {
    const out: RevoicedLine[] = [];
    for (const raw of text.split("\n")) {
      let line = raw.replace(/^\s*\d+\.\s*/, "");
      let key: string | null = null;
      for (const [k, re, frame] of GUIDED_SEEDS) {
        if (re.test(line)) { key = k; line = line.replace(re, frame); break; }
      }
      if (key === null) {
        /* An old-style literal seed riding on a numbered line. */
        for (const seed of Object.keys(SEED_TO_YOU).sort((a, b) => b.length - a.length)) {
          if (line.startsWith(seed)) { line = SEED_TO_YOU[seed] + line.slice(seed.length); break; }
        }
      }
      const content = line.replace(/\s+/g, " ").trim();
      if (!content || NA_ONLY.test(content.replace(/[.!?]+$/, ""))) continue;
      out.push({ key, text: sentence(toYouWords(content)) });
    }
    return out;
  }
  /* Chained-chip format: seeds inline in one blob. */
  const seeds = Object.keys(SEED_TO_YOU)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${seeds.join("|")})`, "g"));
  const out: RevoicedLine[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (SEED_TO_YOU[part] !== undefined) {
      const content = (parts[i + 1] ?? "").trim();
      if (!NA_ONLY.test(content.replace(/\.$/, ""))) {
        out.push({ key: null, text: `${SEED_TO_YOU[part]}${toYouWords(content)}` });
      }
      i += 1; // the content is consumed with the seed
    } else {
      const loose = part.trim();
      if (loose && !NA_ONLY.test(loose.replace(/\.$/, ""))) out.push({ key: null, text: toYouWords(loose) });
    }
  }
  /* One sentence per fragment: the about-you answer is a chain of
      chip-started fragments, so each becomes its own sentence instead of
      a run-on. */
  return out.map((l) => {
    const f = l.text.replace(/\s+/g, " ").trim();
    if (!f) return { key: l.key, text: "" };
    const cased = f.charAt(0).toUpperCase() + f.slice(1);
    return { key: l.key, text: /[.!?]$/.test(cased) ? cased : `${cased}.` };
  }).filter((l) => l.text !== "");
}

/** The about-you text, re-voiced to "you", dead chips dropped. */
/* ------------------------------------------------- dictation cleanup --- */

/* PM report 2026-12-27, on a profile reading "You think the...",
   "you're you're a you're an aspiring actor" and "You are, you are moving
   here to learn".

   This block is the FALLBACK path. The AI writer (profile-writer.v7)
   already forbids stutters and half-sentences, but when it has no key,
   times out, refuses, or returns something the sanitizer rejects,
   rulesSummaries answers instead - and this is what it says. Dictation
   arrives with every restart and every abandoned thought intact, and all
   that happened to it was a pronoun swap.

   These two rules only DROP and DEDUPE her own words. Nothing is ever
   completed, rephrased or invented: an unfinished thought leaves nothing
   behind, which is the honest answer and the one the grounding rule
   requires. */

/** A word that cannot END a finished thought. A sentence stopping on one
 *  is a restart the person abandoned, not something they said. */
const DANGLING_END = new Set([
  "the", "a", "an", "and", "but", "or", "so", "to", "of", "in", "on", "at",
  "for", "with", "that", "which", "is", "are", "was", "were", "am", "be",
  "been", "you", "your", "my", "it", "he", "she", "they", "we", "if", "as",
  "than", "then", "very", "just", "about", "like", "because", "mean",
  "means", "think", "thinks", "from", "by", "into", "over", "up",
]);

/** Collapse a spoken restart, keeping the attempt that was finished.
 *
 *  Two shapes, both from the reported transcript:
 *    "I I do like" / "to to drink"      - a word said twice in a row
 *    "I'm I'm a I'm an aspiring actor"  - the opener tried again
 *
 *  The second only applies when the repeats are CLOSE and nothing joins
 *  them: "you are quiet AND you are reserved" is two real clauses, and
 *  collapsing it would delete something she said. */
function collapseRestarts(line: string): string {
  let out = line;
  /* The same word (or "word," ) immediately repeated. Runs collapse by
     repeating the pass - "I I I" is one stutter, not two. */
  for (let i = 0; i < 3; i += 1) {
    out = out.replace(/\b([\w']+)\b(\s*,)?\s+\1\b/gi, "$1");
  }
  /* The opener restarted with nothing but a comma between - "I am, I am
     moving here to learn". Tight on purpose: only the same opener, only a
     comma, so a real two-clause sentence is untouched. */
  out = out.replace(
    /\b(you(?:'re| are| were| have|'ve)?)\s*,\s*\1\b/gi,
    (_m, opener: string) => opener,
  );
  /* An opener tried again after nothing but an ARTICLE - "you're a
     you're an aspiring actor". The gap is deliberately tiny and may hold
     no comma and no content word: "You love panipuri, normal, you mean"
     is two clauses, not a stutter, and treating it as one deleted
     panipuri from her profile. */
  out = out.replace(
    /\b(you(?:'re| are| were| have|'ve)?)\s+(?:a|an|the|my|your)\s+\1\b/gi,
    (_m, opener: string) => opener,
  );

  return out.replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
}

/** True when a sentence was abandoned rather than finished. */
function isUnfinished(sentence: string): boolean {
  const bare = sentence.replace(/[.!?…]+\s*$/u, "").replace(/[,;:]+\s*$/, "").trim();
  if (!bare) return true;
  const words = bare.split(/\s+/);
  const last = words[words.length - 1]!.toLowerCase().replace(/[^\w']/g, "");
  if (!last) return true;
  /* A one-word answer can be the whole answer ("Nobody."), so length is
     never the test - only whether it STOPS on a word that needs more. */
  return DANGLING_END.has(last);
}

/** Drop the thoughts the person abandoned, keep the ones they finished. */
function dropUnfinished(line: string): string {
  const parts = line.match(/[^.!?…]+(?:[.!?…]+|$)/gu) ?? [line];
  const kept: string[] = [];
  for (const raw of parts) {
    let p = raw.trim();
    if (!p) continue;
    /* Trim the trailing clause rather than losing the sentence. She said
       "I love panipuri, normal, I mean," - the hedge is the last clause,
       and dropping the whole line would take panipuri with it. Peel
       comma-clauses off the end until it stops on a real word. */
    let guard = 0;
    while (p && isUnfinished(p) && p.includes(",") && guard < 6) {
      p = p.replace(/,[^,]*$/, "").trim();
      guard += 1;
    }
    if (!p || isUnfinished(p)) continue;
    /* An ellipsis is dictation trailing off, never punctuation to keep. */
    p = p.replace(/…/gu, "").replace(/\.{2,}/g, "").trim();
    if (p) kept.push(/[.!?]$/.test(p) ? p : `${p}.`);
  }
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

export function revoiceAboutYou(text: string): string {
  return revoicedLines(text)
    .map((l) => dropUnfinished(collapseRestarts(l.text)))
    .filter(Boolean)
    .join(" ")
    .replace(/\byou am\b/gi, "you are")
    .replace(/,\s*\./g, ".")
    .replace(/here is ([A-Z])/, (_m, c: string) => `here is ${c.toLowerCase()}`)
    .replace(/\s+/g, " ")
    .trim();
}

/* PM profile report: "You are in you are single currently. you was in a
   relationship earlier." - the marital answer carries two clauses and
   they read as one run-on sentence. Say them as one: "You're single
   currently and you were in a relationship earlier." */
function maritalLine(v: string): string {
  const t = lc(toYouWords(v))
    .replace(/\byou was\b/gi, "you were")
    .replace(/\. (you (?:are|were)\b.*)$/i, " and $1");
  const out = `You're ${t}.`
    .replace(/\byou're you are\b/gi, "you're")
    .replace(/\byou are you are\b/gi, "you're");
  return out[0].toUpperCase() + out.slice(1);
}

function sentence(s: string): string {
  const t = s.trim();
  if (!t) return "";
  const capped = t[0].toUpperCase() + t.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

/** A stored value opened into a sentence: first letter lowercased, trailing
    stop dropped - the sentence around it carries the punctuation. */
/** Typed "Other" food/drink answers can end in a self-praise tail
    ("simple and home made food is good", "ayurvedic drink is the
    best") - PM profile report. The frame around the words already says
    the endorsement; drop the tail. */
const stripPraise = (s: string): string =>
  s.replace(/\s+is\s+(?:the\s+)?(?:best|good|great|amazing|delicious|favourite|favorite)\b[.!]?$/i, "");

const lc = (s: string): string => {
  /* Leading dots too: a stored chip answer can begin with the guided
     starter's "..." ("..I do household work"), and "is ..I do" is not a
     sentence. */
  const t = correctSpelling(s.trim().replace(/^[.\s]+/, "").replace(/[.!?]+$/, ""));
  return t ? t[0].toLowerCase() + t.slice(1) : t;
};

/** A profession, said either as a sentence ("I work as a product manager")
    or as a bare noun ("Accountant"), read into one natural sentence. The
    a/an is Ally's scaffolding around the person's own word - their word is
    never paraphrased, never summarised. */
function workPhrase(who: "you" | "I", profession: string): string {
  const t = profession.trim().replace(/[.!?]+$/, "");
  if (/^i\s+(work as|am|'m|do)\b|^my\s+(job|work)\s+is\b/i.test(t))
    return sentence(who === "you" ? t.replace(/^i\b/i, "You") : t);
  /* NOT EVERY ANSWER IS A NOUN. PM 2026-12-14: "preparing for
     competitive exams" came out as "Work-wise, you're A preparing for
     competitive exams." An answer that begins with a gerund describes
     an activity, not a job title, and takes no article. */
  const activity = /^\w+ing\b/i.test(t);
  const article = activity ? "" : `${/^[aeiou]/i.test(t) ? "an" : "a"} `;
  return who === "you"
    ? `Work-wise, you're ${article}${lc(t)}.`
    : `Work-wise, I'm ${article}${lc(t)}.`;
}

/** The stored occupation labels, as a person says them. */
const OCCUPATION_PHRASE: Record<string, string> = {
  "Student": "a student",
  "Working professional": "a working professional",
  "Homemaker": "a homemaker",
  "Freelancer": "a freelancer",
  "Currently not working": "currently not working",
  "Retired": "retired",
};

/* The drink labels ride in the eating multi (the eating question offers
   "Coffee lover" next to "Veg only"), but they are DRINK vocabulary: said
   once, in the drink line, never repeated in the food line (PM report
   2026-12-03: "this has been phrased redundantly - Food-wise, you're
   north indian and coffee lover. And to drink, it's coffee."). */
const DRINK_LABELS = ["Coffee lover", "Tea lover", "Green tea", "Black coffee"];
/* PM 2026-12-26: a TYPED drink ("coconut water with chia seeds") must not
   land in the "I eat ..." line - DRINK_LABELS only covers the chips, so the
   typed answer sailed straight into the food sentence in the summary. */
const isDrinkItem = (l: string): boolean =>
  DRINK_LABELS.includes(l)
  || /\b(coffee|tea|juice|coconut water|smoothie|shake|lassi|beer|wine|soda|cola|water|drink)\b/i.test(l);

/** A multi-select answer, back to a list. */
const multi = (v: string | undefined): string[] =>
  (v ?? "").split(" | ").map((x) => x.trim()).filter(Boolean);

/** A multi answer read in prose: "a, b and c", not "a | b | c". */
const proseList = (v: string | undefined): string => {
  const items = multi(v);
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
};

/* The four looking-for themes are full chip sentences ("Help me know the
   places nearby"); in prose they collapse to what the person means
   (PM request 2026-12-03). Old chip values and typed custom answers
   pass through, lower-cased so they sit mid-sentence. */
const LOOK_FOR_PROSE: Record<string, string> = {
  /* The chips as they read since 2026-12-21, one per thing Ally does. */
  "Answer my questions about this city": "answers about the city",
  "Point me to places to live": "help finding a place to live",
  "Show me the essentials nearby": "the essentials nearby",
  "Show me places to explore": "places to explore",
  "Tell me what's happening nearby": "what's happening nearby",
  "Connect me with locals who can help": "locals who can help",
  "Help me build a routine here": "help building a routine",
  /* THE OLDER WORDINGS, kept because they are STORED. A person who
     answered before 2026-12-21 has one of these in their profile, and a
     missing entry here would print the raw chip sentence back at them
     mid-paragraph. Never offered again - LOOKING_FOR_THEMES is what the
     screen shows - only read. */
  "Help me set up - house, wifi, the basics": "help with setting up home",
  "Help me know the places nearby": "the places nearby",
  "Help me know what's happening around": "what's happening around",
  "Help me find company for errands": "company for errands",
};

/** A value the person TYPED, made readable after "looking for".
 *
 *  PM report 2026-12-27: the summary read "Right now, I'm looking for
 *  connect me with relevant people who can and the essentials nearby."
 *  LOOK_FOR_PROSE turns each canonical chip into a noun phrase, and the
 *  fallback simply lowercased whatever else was stored - so an
 *  IMPERATIVE SENTENCE landed in a noun-phrase slot. The comment above
 *  anticipated exactly this for older canonical wordings; a value the
 *  person typed was never covered, though pickOpen deliberately keeps
 *  one (allowCustom: "anything typed joins the selection verbatim").
 *
 *  The chips are all imperatives addressed to Ally, and a person typing
 *  their own answer copies that shape. Dropping the lead-in leaves the
 *  thing they actually want, which is what reads after "looking for". */
const deImperative = (v: string): string => {
  const t = v.trim();
  const leads: [RegExp, string][] = [
    [/^connect me with\s+/i, ""],
    [/^point me to\s+/i, ""],
    [/^show me\s+/i, ""],
    [/^tell me about\s+/i, ""],
    [/^tell me\s+/i, ""],
    [/^help me find\s+/i, ""],
    [/^help me build\s+/i, ""],
    [/^help me\s+/i, ""],
    [/^answer my\s+/i, ""],
    [/^find me\s+/i, ""],
    [/^i want\s+/i, ""],
    [/^i'm looking for\s+/i, ""],
    [/^looking for\s+/i, ""],
  ];
  for (const [re, to] of leads) {
    if (re.test(t)) return lc(t.replace(re, to).trim());
  }
  return lc(t);
};

/** A looking-for answer, readable after "looking for". */
const lookingForProse = (v: string | undefined): string =>
  proseList(
    multi(v)
      .map((x) => LOOK_FOR_PROSE[x] ?? deImperative(x))
      .join(" | ")
  );

/** The single-value transform, for tests. */
export const lookingForProseForTests = (v: string): string =>
  LOOK_FOR_PROSE[v] ?? deImperative(v);

/** The person's time-off like, from the chip-seeded about-you fragments:
    the words after "Weekends, I like" or "A free evening for me is",
    never the first comma of the raw blob (that is a chip starter word
    like "weekdays", not a like). */
const leisureFromAbout = (about: string): string => {
  const weekend = about.match(/Weekends, I like\s+(.+?)\./);
  const evening = about.match(/A free evening for me is\s+(.+?)\./);
  return (weekend?.[1] ?? evening?.[1] ?? "").trim();
};

/** The label a person chose, without the example clause after the dash. */
const shortLabel = (o: string): string => o.split(" - ")[0];

function anchorLine(a: Record<string, string>): string {
  if (!a.anchor_address) return "";
  /* WHOSE PLACE IT IS. PM 2026-12-14, on a profile that read "You're
     currently not working." and then "Your days usually happen around
     MyBranch, SN Towers...": the address she gave is her FIANCE'S
     office - the question asked for it by name - and calling it where
     HER day happens is a claim about her she never made. The six
     wordings below each name an owner; this one names the person she
     told Ally about. */
  /* Treatment is a hospital, not a workplace (PM 2026-12-14). */
  if (a.moved_reason === "medical"
      || a.moved_reason === "I moved for medical treatment, mine or someone else's") {
    const forWho = a.moved_for_who?.trim();
    return forWho
      ? `${possessiveOther(forWho)[0]!.toUpperCase()}${possessiveOther(forWho).slice(1)} treatment is at ${a.anchor_address}.`
      : `Your treatment is at ${a.anchor_address}.`;
  }
  const who = a.moved_for_who?.trim();
  if (who) return `${possessiveOther(who)[0]!.toUpperCase()}${possessiveOther(who).slice(1)} work is at ${a.anchor_address}.`;
  if (a.moved_reason === "I moved for my studies") return `Your college is in ${a.anchor_address}.`;
  if (a.moved_reason === "I'm a homemaker, not working right now")
    return `Your spouse's or family's work or college is in ${a.anchor_address}.`;
  if (a.moved_reason === "I moved for my spouse's job")
    return `Your spouse's office is in ${a.anchor_address}.`;
  if (a.moved_reason === "I moved for a job") return `Your office is in ${a.anchor_address}.`;
  return `Your days usually happen around ${a.anchor_address}.`;
}

/** The private profile: complete sentences to the person, in paragraphs. */
function buildParagraphs(a: Record<string, string>): string[] {
  a = backfillFromBlob(a);
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "you";
  const paragraphs: string[][] = [];

  /* --- who you are and your move --- */
  const move: string[] = [`You are ${name}.`];
  /* The city the person is setting up in - asked in onboarding since the
     product is for any city (2026-12-03).

     IT USED TO FALL BACK TO "Bengaluru" (PM 2026-12-13: "REMOVE ALL
     DEFAULTS TO Bengaluru"). The fallback was for answers written before
     the city question existed, but the result was a PROFILE that told
     someone they had moved to a city they had never named - a fabricated
     fact about their own life, on the one screen they are asked to check
     and approve. The question is mandatory now, so an answer without a
     city is one Ally failed to collect, and "your new city" says exactly
     that without inventing a place. */
  const to = a.city?.trim() || "your new city";
  if (isNew) {
    const from = a.moved_from ? ` from ${a.moved_from}` : "";
    /* PM rule 2026-12-04 ("No need to write \"the count starts the day you
       land. \" Why should user be interested in the count?"): the person
       is told they haven't arrived, and nothing about a count. */
    if (a.arrived_on === NOT_ARRIVED_YET) {
      move.push(`You are moving to ${to}${from}. You haven't arrived yet.`);
    } else {
      const when = a.arrived_on ? `, and you arrived ${a.arrived_on.toLowerCase()}` : "";
      move.push(`You moved to ${to}${from}${when}.`);
    }
    if (a.moved_reason && REASON_LINE[a.moved_reason]) move.push(REASON_LINE[a.moved_reason]);
    if (a.moved_reason?.startsWith("Something else - ") && a.moved_reason.length > "Something else - ".length)
      move.push(sentence(a.moved_reason.slice("Something else - ".length)));
    const withLine = a.arrived_on === NOT_ARRIVED_YET ? WITH_LINE_PLANNED : WITH_LINE_ARRIVED;
    if (a.moved_with) {
      /* THEIR OWN WORDS WHEN NO CHIP FITS. PM 2026-12-14: "USER HAD
         MENTIONED SHE IS MOVING WITH HER BOYFRIEND AND DOG." The four
         chips are On my own / With family / With friends / Family
         joining later, and the field is free text, so "my boyfriend and
         my dog" matched none of them and the profile said nothing about
         who was coming - having been told. */
      const planned = a.arrived_on === NOT_ARRIVED_YET;
      /* EVERY "my", not just the first: "my boyfriend and my dog" read
         back as "your boyfriend and my dog". A leading "with" goes too,
         since the sentence supplies its own. */
      const company = lc(a.moved_with)
        .replace(/^with\s+/i, "")
        .replace(/\bmy\b/gi, "your")
        .replace(/[.!?]+$/, "");
      move.push(withLine[a.moved_with]
        ?? (planned
          ? `You're moving here with ${company}.`
          : `You moved here with ${company}.`));
    }
    if (a.stay_length && STAY_LINE[a.stay_length]) move.push(STAY_LINE[a.stay_length]);
  } else {
    const when = a.arrived_on ? ` You've been here ${a.arrived_on.toLowerCase()}.` : "";
    move.push(`You've been living in ${to} a while.${when}`);
    /* WHY THEY CAME is theirs whether they arrived last week or five
       years ago. These two lines existed only in the new-arrival branch,
       so someone who said "No, I've been living here a while" had their
       reason - and anything they typed under "Something else" - dropped
       from the profile entirely (found 2026-12-14 while checking that a
       typed answer is saved: it was saved, and then not shown). */
    if (a.moved_reason && REASON_LINE[a.moved_reason]) move.push(REASON_LINE[a.moved_reason]);
    if (a.moved_reason?.startsWith("Something else - ") && a.moved_reason.length > "Something else - ".length)
      move.push(sentence(a.moved_reason.slice("Something else - ".length)));
  }
  paragraphs.push(move);

  /* --- where your life is --- */
  const where: string[] = [];
  if (a.has_place === "Yes") where.push("You have a place to stay.");
  else if (a.has_place === "Staying somewhere temporary") where.push("You're staying somewhere temporary for now.");
  else if (a.has_place) where.push("You're still looking for a place.");
  const areas = multi(a.home_area).filter((x) => x !== "Not sure yet");
  if (areas.length === 1) where.push(`You're staying in ${areas[0]}.`);
  else if (areas.length > 1) where.push(`You're looking at ${proseList(a.home_area)} to stay.`);
  if (a.languages) where.push(`You speak ${proseList(a.languages)}.`);
  /* Every chip has a line. "Prefer not to say" deliberately has none -
     a person who declined is not described (PM 2026-12-21 added the two
     middle ones; before that, someone engaged was stored as Single). */
  const MARITAL_LINE: Record<string, string> = {
    "Single": "You're single.",
    "In a relationship": "You're in a relationship.",
    "Engaged": "You're engaged.",
    "Married": "You're married.",
  };
  /* "Prefer not to say" deliberately has no line - a person who declined
     is not described. Any other free-text status is read back in their
     words (PM 2026-12-23: "In relationship as of now" must not vanish). */
  if (a.marital_status && a.marital_status !== "Prefer not to say")
    where.push(MARITAL_LINE[a.marital_status] ?? maritalLine(a.marital_status));
  const occ = multi(a.occupation)
    .map((o) => OCCUPATION_PHRASE[o] ?? lc(o))
    .filter(Boolean);
  if (occ.length) where.push(`You're ${occ.join(" and ")}.`);
  if (a.profession) where.push(workPhrase("you", a.profession));
  if (a.native_place) where.push(`Your native place is ${a.native_place.replace(/\.$/, "")}.`);
  const anchor = anchorLine(a);
  if (anchor) where.push(anchor);
  if (where.length) paragraphs.push(where);

  /* --- in your own words, and what you want right now --- */
  const own: string[] = [];
  /* Re-voiced, never raw: no "I" in "How Ally sees you" (PM request
      2026-12-03). */
  /* Guided lines whose topic a structured field already states are
     dropped HERE, before the lexical pass: the field line says the fact
     in natural language ("You speak Hindi, Gujarati and Punjabi."), and
     the blob's raw line for the same question is the redundancy. Only
     what no field covers survives from the person's own words. */
  const revoiced = a.about_you
    ? revoicedLines(a.about_you)
        .filter((l) => {
          if (l.key === null || !COVERED_BY[l.key]?.(a)) return true;
          /* PM 2026-12-23: a partial occupation field (the chip "Student")
             must not swallow the blob's extra words ("was a professional
             earlier") - that nuance exists nowhere else. */
          if (l.key === "occupation"
              && /\b(was|earlier|previously|used to)\b/i.test(l.text)
              && !/\b(was|earlier|previously|used to)\b/i.test((a.occupation ?? "") + " " + (a.profession ?? ""))) {
            return true;
          }
          return false;
        })
        .map((l) => l.text)
        .join(" ")
    : "";
  /* A PLACEHOLDER, filled at the end. The whole Tell Me About Yourself
     answer used to be re-voiced straight in here, which is what the PM
     reported on 2026-12-10 ("ENSURE THAT THERE IS NO DUPLICATION IN THE
     PROFILE OR SUMMARY"): every fact appeared twice, once as a clean
     structured line and again inside the transcript dump, along with the
     things a person says out loud and never writes ("Okay.", "You're a
     house... Homemaker"). It cannot be deduplicated here, because half
     the structured lines are built BELOW this point - so the whole
     paragraph list is built first and the duplicates removed last. */
  const REVOICED_SLOT = "[[revoiced]]";
  if (revoiced) own.push(REVOICED_SLOT);
  /* No duplicates: if the re-voiced text already says it, the field
      line stays out. */
  const saidAlready = (v: string) =>
    Boolean(revoiced) && revoiced.toLowerCase().includes(lc(v).replace(/\.$/, "").toLowerCase());
  if (a.passion) {
    /* The passion answer may carry several clauses ("gardening and
        painting"); only the ones the about-you text did not already say
        earn a field line, so nothing is repeated. */
    const unsaid = a.passion.split(" and ").filter((c) => c && !saidAlready(c));
    if (unsaid.length) own.push(`You're passionate about ${unsaid.map(lc).join(" and ")}.`);
  }
  if (a.looking_for && !saidAlready(lookingForProse(a.looking_for)))
    own.push(`Right now, you're looking for ${lookingForProse(a.looking_for)}.`);
  if (own.length) paragraphs.push(own);

  /* --- your days, your tastes --- */
  const days: string[] = [];
  /* The field values are the person's own words, first person included
     ("I do household work"), and the private profile talks TO the
     person - so they are re-voiced like the blob, never pasted raw. */
  if (a.weekdays) days.push(`A typical weekday for you is ${lc(toYouWords(a.weekdays))}.`);
  if (a.weekends) days.push(`Your weekends are ${lc(toYouWords(a.weekends))}.`);
  if (a.free_time) days.push(`A free evening for you is ${lc(toYouWords(a.free_time))}.`);
  if (a.hopes) days.push(`What would make your stay comfortable and memorable for you is ${lc(toYouWords(a.hopes))}.`);
  const personality = multi(a.meeting_people)
    .map(shortLabel)
    /* PM profile report: "I'd say I'm quiet and reserved, the helper." -
       "the helper" is the role chip on the question, not a personality
       trait the person chose to be described by. PM 2026-12-26: drop it
       even when embedded in a longer label, and never list a trait twice
       ("easygoing and balanced, the helper, easygoing and balanced"). */
    .filter((l) => !/\bthe helper\b/i.test(l))
    .filter((l, i, arr) => arr.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i);
  if (personality.length) days.push(`You'd describe yourself as ${personality.map(lc).join(", ")}.`);
  const allEating = multi(a.food_veg);
  const eating = allEating.filter((l) => !isDrinkItem(l));
  const drinkLabels = allEating.filter((l) => isDrinkItem(l));
  /* A DIET is something you ARE; a DISH is something you love. PM
     2026-12-14: "Food-wise, you're pani puri, gulab jamun, ice cream
     and chole kulche." The one phrasing fitted the chip labels it was
     written for and nothing else - and food_veg holds the person's own
     dishes now. Split by the closed chip list, which is a set
     operation, not a reading of the words. */
  const diets = eating.filter((l) => EATING_PREFERENCES.includes(l));
  const dishes = eating.filter((l) => !EATING_PREFERENCES.includes(l));
  if (diets.length) days.push(`Food-wise, you're ${proseList(diets.join(" | ")).toLowerCase()}.`);
  if (dishes.length) days.push(`When it comes to food, you love ${proseList(dishes.map(stripPraise).join(" | ")).toLowerCase()}.`);
  /* The drink is said once: the drink field's own words when there are
     any (they can be more specific - "filter coffee"), else the labels
     picked on the eating question. */
  const drinkSaid = a.food_drink || drinkLabels.map((l) => l.toLowerCase()).join(" and ");
  if (drinkSaid) days.push(`${eating.length ? "And to drink" : "To drink"}, it's ${lc(stripPraise(drinkSaid))}.`);
  if (days.length) paragraphs.push(days);

  /* --- the rules you set --- */
  const rules: string[] = [];
  /* A dislike arrives two ways: typed into the dislikes question as a thing
     ("malls"), or said in the about-you answer as a sentence ("I hate
     crowded malls"). The thing slots into the rule; the sentence stands as
     the person said it, re-voiced to "you". */
  if (a.absolute_nos) {
    const nos = a.absolute_nos.trim().replace(/[.!?]+$/, "");
    rules.push(
      /^i\b/i.test(nos) ? sentence(nos.replace(/^i\b/i, "You")) : `Ally will never suggest ${lc(nos)}.`
    );
  }
  if (a.spend_max) rules.push(`The most you'd spend at a time on food or coffee is about ₹${a.spend_max.replace(/[^\d]/g, "")}.`);
  if (a.checkin_ok && CHECKIN_LINE[a.checkin_ok]) rules.push(CHECKIN_LINE[a.checkin_ok]);
  if (a.open_to_meet === "Yes, open to both") rules.push("You're open to Ally introducing you to new people.");
  if (a.open_to_meet?.startsWith("Yes, preferably")) rules.push(`You're open to meeting new people - ${a.open_to_meet.replace("Yes, preferably ", "preferably ")}.`);
  if (a.open_to_meet === "Not right now") rules.push("You'd rather Ally didn't introduce you to anyone for now.");
  if (!isNew && a.helper_role && HELPER_LINE[a.helper_role]) rules.push(HELPER_LINE[a.helper_role]);
  if (rules.length) paragraphs.push(rules);

  /* PM rule 2026-12-09, verbatim: "Every sentence in the profile must
     start in a new row". Each sentence is its own row: a paragraph is a
     block of rows, not a run-on line. */
  return fillRevoiced(paragraphs, REVOICED_SLOT, revoiced)
    .filter((p) => p.length).map((p) => p.join("\n"));
}

/** The public summary: the person's own voice, "I am…", complete sentences. */
function buildPublic(a: Record<string, string>): string {
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "A newcomer";
  const bits: string[] = [];

  /* PM 2026-12-14, comparing profile against summary: the summary read
     "staying in Dawrpui Vengthar | Mission Veng" - the STORED value,
     separator and all. The profile said it properly two lines up; only
     this one printed the raw field. */
  const areasPicked = multi(a.home_area).filter((x) => x !== "Not sure yet");
  /* PM 2026-12-14: "USER CAN'T STAY IN SO MANY PLACES. USER ONLY
     SPECIFIED PREFERRED AREA" - the summary read "staying in
     Chanakyapuri, Dhaula Kuan, Hauz Khas, Sarojini Nagar and Vasant
     Kunj". The question asks which areas someone is CONSIDERING, and
     up to five answers are allowed; saying they live in all five is
     a claim they never made. One area is where they are; several are
     where they are looking. */
  /* ONE area is a clause - "new to Gurugram, staying in Hauz Khas".
     SEVERAL need a sentence of their own: dropped into the middle it
     read "I've been in Gurugram, looking at A, B, C, D and E a while
     now." */
  const area = areasPicked.length === 1 ? `, staying in ${areasPicked[0]}` : "";
  const areaSentence = areasPicked.length > 1
    ? `I'm looking at ${proseList(areasPicked.join(" | "))}.`
    : "";
  /* The person's own city, never a typed-in one. */
  /* The same removal as the private summary above, and it matters MORE
     here: this is the text OTHER PEOPLE read. A public summary that
     named a city the person never gave would be Ally telling strangers
     something about them that they never said (PM 2026-12-13: "REMOVE
     ALL DEFAULTS TO Bengaluru"). */
  const to = a.city?.trim() || "a new city";
  bits.push(isNew ? `I'm ${name}, new to ${to}${area}.` : `I'm ${name}, I've been in ${to}${area} a while now.`);
  if (areaSentence) bits.push(areaSentence);

  const eating = multi(a.food_veg).filter((l) => !isDrinkItem(l));
  /* PM rule 2026-12-04 ("In what others see 'I eat south indian and
     thai. ' is written. Neither profile nor how others see captures all
     the food preferences. PLS FIX IT"): EVERY picked option is said, in
     the stored order - the old slice(0, 2) silently dropped the rest of
     what the person chose on the eating question. */
  if (eating.length) {
    /* PM 2026-12-14: "IN SUMMARY WE DON'T NEED TO SHOW LIST OF ALL
       FAVORITE FOOD/ DRINK ITEMS. Just 2 food ueams is sufficient."
       Ten dishes read as an inventory, not an introduction - and this
       is the text OTHER PEOPLE see. The PROFILE still names every one;
       a summary is meant to be shorter.

       Saying "and more" matters: three of ten joined by "and" would
       read as the whole list, which is the inconsistency the PM
       reported on 2026-12-14 about pizza. */
    const shown = eating.slice(0, 2);
    const rest = eating.length - shown.length;
    const list = proseList(shown.map(stripPraise).join(" | ")).toLowerCase();
    bits.push(rest > 0 ? `I eat ${list}, and more besides.` : `I eat ${list}.`);
  }

  const leisure = a.weekends || a.free_time || (a.about_you ? leisureFromAbout(a.about_you) : "");
  if (leisure) {
    const phrase = leisure.toLowerCase().replace(/^(i like to? |i |you )/, "").replace(/[.!?]+$/, "").trim();
    /* "I like go out for coffee" - PM 2026-12-14. A weekend answer is
       written in whatever shape the person chose, and the frame fits
       only two of the three: a gerund ("napping", "spending time") and
       a noun phrase ("coffee with friends") need no "to", while a bare
       verb ("go out", "watch a film") does. Unknown shapes take no
       "to", which is right for a noun phrase and leaves only an
       uncommon verb reading oddly - the previous behaviour for every
       verb. OUTPUT grammar, not a reading of what the words mean. */
    const LEISURE_VERB = /^(go|goes|do|does|did|love|enjoy|prefer|like|watch|play|read|meet|visit|explore|hang|cook|walk|run|shop|travel|sleep|chill|relax|catch|take|see|eat|drink|call|talk|study|work|have|get|make)\b/i;
    const to = !/^\w+ing\b/i.test(phrase) && LEISURE_VERB.test(phrase) ? "to " : "";
    if (phrase) bits.push(`On my time off, I like ${to}${phrase}.`);
  }

  if (a.profession) bits.push(workPhrase("I", a.profession));
  if (a.looking_for) bits.push(`Right now, I'm looking for ${lookingForProse(a.looking_for)}.`);
  if (a.passion) bits.push(`I'm passionate about ${lc(a.passion)}.`);

  const personality = multi(a.meeting_people)
    .map(shortLabel)
    /* PM profile report: "I'd say I'm quiet and reserved, the helper." -
       "the helper" is the role chip on the question, not a personality
       trait the person chose to be described by. PM 2026-12-26: drop it
       even when embedded in a longer label, and never list a trait twice
       ("easygoing and balanced, the helper, easygoing and balanced"). */
    .filter((l) => !/\bthe helper\b/i.test(l))
    .filter((l, i, arr) => arr.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i);
  /* EVERY pick, like the eating line above. The slice(0, 2) here was the
     same defect the PM reported for food on 2026-12-04 ("Neither profile
     nor how others see captures all the food preferences"), left behind
     on this line: a person who picked three descriptions was shown two,
     joined by a comma as though that were all of them (PM 2026-12-14,
     on profile-vs-summary consistency). */
  if (personality.length) bits.push(`I'd say I'm ${personality.map(lc).join(", ")}.`);

  return bits.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}


export { buildParagraphs, buildPublic, toYouWords };

/* PM rule 2026-12-10: the profile screen shows "the profile data
   information, where every sentence will start with a new row, and a
   summary section where again every sentence will start with a new row."

   Prose only. A speech transcript is NOT run through this: it usually
   arrives with no punctuation at all, so there is nothing to split on,
   and inventing breaks would stop it being the person's words "as is"
   (the mic puts each burst on its own row instead). What this lays out
   is the model-written profile and summary, which do have punctuation.

   Three things must never be mistaken for the end of a sentence: a
   decimal ("Rs. 2.5 lakh"), an abbreviation ("Pvt. Ltd."), and an
   initial ("J. K."). A split there would cut a sentence in half, which
   is worse than not splitting at all. */
const NEVER_ENDS_A_SENTENCE = new Set([
  "rs", "pvt", "ltd", "inc", "co", "mr", "mrs", "ms", "dr", "prof",
  "st", "jr", "sr", "no", "vs", "etc", "approx", "dept", "est",
  "e.g", "i.e", "a.m", "p.m",
]);

function rowsOf(row: string): string {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < row.length; i += 1) {
    const c = row[i];
    if (c !== "." && c !== "!" && c !== "?") continue;
    /* A sentence ends only where the next one visibly begins: whitespace
       then a capital or an opening quote. "2.5" and "a.m." fail here. */
    const ahead = /^\s+["'“‘]?[A-Z]/.exec(row.slice(i + 1));
    if (!ahead) continue;
    if (c === ".") {
      const before = row.slice(start, i);
      const lastWord = (before.match(/([A-Za-z.]+)$/)?.[1] ?? "").toLowerCase();
      /* An abbreviation, or a single letter, which is an initial. */
      if (NEVER_ENDS_A_SENTENCE.has(lastWord) || /^[a-z]$/.test(lastWord)) continue;
    }
    out.push(row.slice(start, i + 1).trim());
    start = i + 1 + (row.slice(i + 1).match(/^\s*/)?.[0].length ?? 0);
    i = start - 1;
  }
  const tail = row.slice(start).trim();
  if (tail) out.push(tail);
  return out.join("\n");
}

/** The text with one sentence per row. Blank lines between paragraphs are
 *  kept, rows already on their own line are left alone, and running it a
 *  second time changes nothing. */
export function sentenceRows(text: string): string {
  if (!text.trim()) return "";
  return text
    .split(/\n{2,}/)
    .map((para) =>
      para.split("\n").map((r) => rowsOf(r.trim())).filter((r) => r !== "").join("\n"))
    .filter((p) => p !== "")
    .join("\n\n");
}


/* The content words of a line, for deciding whether two lines say the same
   thing. Short words and the second-person scaffolding carry no meaning
   here, so they are not evidence of a repeat. */
const FILLER = new Set([
  "you", "your", "yours", "the", "and", "for", "with", "that", "this", "here",
  "are", "was", "were", "have", "has", "had", "its", "from", "into", "about",
  "been", "being", "they", "them", "their", "what", "when", "where", "which",
  "would", "could", "will", "not", "但", "yeah", "okay", "well", "mean", "like",
]);
const contentWords = (line: string): string[] =>
  (line.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !FILLER.has(w));

/** Replaces the re-voiced placeholder with only those of its sentences that
 *  the structured lines have not already said.
 *
 *  A sentence counts as already said when nearly ALL of its content words
 *  appear among the structured lines (0.8): the pass exists for the
 *  verbatim repeat ("You're married." said twice), and the bar is
 *  deliberately high because dropping a sentence the person meant is
 *  worse than leaving one near-repeat - a topically related line that
 *  shares a couple of common words ("most", "food") is not a repeat, and
 *  the chip-level COVERED_BY filter above already removes the systematic
 *  duplicates. When nothing survives, the paragraph goes entirely - and
 *  when there are no structured lines at all (no key, nothing extracted),
 *  everything survives, because then their own words are all the profile
 *  has. */
/* PM 2026-12-26: a pure-praise fragment ("Its awesome.") is not a fact.
   A sentence that is ONLY praise - standalone ("Its awesome.") or glued to
   a frame ("...is Its awesome.") - is dropped whole; the real content of the
   answer (the next sentence) still comes through, and the fact itself is
   already a structured line. */
const PRAISE_ONLY =
  /^(?:.*?\b(?:is|was|are|feels?|looks?|seems?)\s+)?(?:it'?s|its|that'?s|so|very|really|just|absolutely)?\s*(?:awesome|amazing|great|good|nice|wonderful|fantastic|perfect|incredible)\s*[.!?]*$/i;

export function fillRevoiced(
  paragraphs: string[][], slot: string, revoiced: string,
): string[][] {
  if (!revoiced) return paragraphs.map((p) => p.filter((l) => l !== slot));
  const structured = paragraphs.flat().filter((l) => l !== slot);
  const known = new Set(structured.flatMap(contentWords));
  const kept = sentenceRows(sentence(revoiced)).split("\n").filter((line) => {
    const words = contentWords(line);
    if (words.length === 0) return false;           // "Okay." and friends
    if (PRAISE_ONLY.test(line.trim())) return false;
    const seen = words.filter((w) => known.has(w)).length;
    return seen / words.length < 0.8;
  });
  return paragraphs.map((p) =>
    p.flatMap((l) => (l === slot ? kept : [l])));
}
