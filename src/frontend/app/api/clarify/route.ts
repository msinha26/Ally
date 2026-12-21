/* ---------------------------------------------------------------------------
   POST /api/clarify — the AI review of a free-text onboarding answer.

   PM rule 2026-12-04 ("REMOVE DETERMINISTIC LAYER DURING ONBOARDING. NO
   DETERMINISTIC RULES SHOULD BE FLLOWED IN ANALYSING CUSTOMER INPUT. NO
   DETERMINISTIC RULE SHOYLD BE FOLLOWED IN SUGGESTING NEXT OR LATER
   QUESTIONS"): this route is now the ONLY reader of a free-text answer
   and the ONLY suggester of follow-up questions and skips. The
   deterministic pass (lib/clarify.ts extractFields, the coverage rule in
   lib/coverage.ts, and the deterministic gates on the model's output) is
   DELETED. When the call cannot answer — no key, a timeout, a refusal,
   an off-spec reply — nothing is pinned, no follow-up surfaces and no
   question is skipped: the answer is stored exactly as written and the
   wired questions carry the flow. There is no deterministic stand-in,
   per the same rule that retired the deterministic follow-up.

   WHAT IS SENT TO THE MODEL: the question's prompt, the answer, the
   option lists, what the person already told Ally, and the wired
   questions that may come next — nothing else. Never other people's
   data. The prompt carries Ally's privacy rule as a hard instruction:
   no questions about health, religion, caste or anything the PRD
   forbids, and the model is told to return null rather than guess. The
   model's reply is funnelled through sanitizeExtracted, which keeps
   what matches a stored option exactly and drops everything else —
   storage hygiene, not a second reading.
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import {
  EATING_PREFERENCES, LANGUAGES, PERSONALITY_TYPES, QUESTIONS, aboutYouChipsInOrder, chipsOf,
  type Answers,
} from "@/lib/onboarding";
import { composeSystemPrompt } from "@/lib/prompts/compose";
import * as areas from "@/lib/areas";
import {
  duplicatesWiredQuestion, groundFollowUp, knownAreaNames,
  sanitizeExtracted, validSkips, verdictOf,
  type ClarifyResult, type FollowUp, type UpcomingQuestion,
} from "@/lib/clarify";

/** Server-only env: never NEXT_PUBLIC_, so the key never reaches the browser
    (PRD 10.1: the web tier "never calls an AI model directly and holds no
    secret keys" — the shipped product moves this call to the app server;
    this route is that call's demo-shaped stand-in on the Next.js server). */
/* Read PER REQUEST, not at module load: in `next dev` the env files are
   read when the server starts, and a module-level const froze whatever
   was there then - a key added to .env.local afterwards stayed invisible
   until a full restart, and the log said "Mistral off" with the key on
   disk (2026-12-15). Server-only: never NEXT_PUBLIC_. */
function apiKey(): string {
  return process.env.MISTRAL_API_KEY?.trim() || "";
}
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";

/* Say it once, where the dev server log is already being read (the same
   pattern as the supabase mirror): a key that is set but silently failing
   is indistinguishable from no key at all (PM 2026-12-03: "MISTRAL_API_KEY
   is already set" - the question became WHICH path actually runs). */
if (process.env.NEXT_RUNTIME || process.env.NODE_ENV === "development" || process.env.NODE_ENV === "production") {
  console.log(apiKey() ? `clarify: Mistral live (${MODEL}, the only reader of a free-text answer)` : "clarify: Mistral off - MISTRAL_API_KEY is not set; free-text answers are stored as written, nothing is pinned, no follow-up is asked and no question is skipped (PM rule 2026-12-04: no deterministic layer during onboarding)");
}
/* The reply budget is 1200 tokens (raised when free-text fields came in),
   and a 1200-token completion can take longer than 8s on mistral-small.
   An aborted call returns the empty result: nothing pinned, nothing
   skipped, EVERY wired question shown - the exact "AI never evaluated my
   answer" symptom (2026-12-15). The page holds its thinking state while it
   waits, so a generous timeout costs nothing visible. */
const TIMEOUT_MS = 30000;

/* The strict schema the model must answer in. Only values from the option
   lists are representable, so "inventing" an area means naming one Ally
   stores. Nullable fields mean "the answer said nothing about this". */
/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the enum is the ACTIVE city's RUNTIME areas, not the
   static Bengaluru seed list. The caller warms areas.getAreas() first,
   so knownAreaNames() is populated; on a cold or failed fetch the enum
   is empty and the model cannot propose an area at all (nothing false
   gets pinned) - sanitizeExtracted validates with the same list
   anyway. */
function extractionSchema(areaNames: string[]) {
  return {
    name: "onboarding_clarify",
    schema: {
      type: "object",
      properties: {
        home_area: {
          type: "array",
          items: { type: "string", enum: areaNames },
          description: "Areas the person is staying in or considering. Empty if none named.",
        },
        food_veg: {
          type: "array",
          /* NO enum (PM report 2026-12-14). It used to be the chip list,
             so the model could return NOTHING ELSE - and a person who
             named dishes ("Biryani, khichri, aalu paratha") had them
             forced onto the nearest chips, which is how "North Indian"
             appeared on a profile that never said it. The v38 rule to
             keep her words was impossible to obey against a schema with
             no room for them. The chips are named in the description
             instead, so they are still preferred where they fit. */
          items: { type: "string" },
          description:
            /* "what they EAT" and "a drink goes in here too" contradicted
               each other on the same field (PM 2026-12-14: "ENSURE THAT
               THE AI SYSTEM PROMOT IS NOT CONTRADICTORY"). The screen
               holds both, so the field says both. */
            "What the answer says they EAT OR DRINK, in THEIR words. Use one of these "
            + "exact labels only when the answer states it that way: "
            + EATING_PREFERENCES.join("; ")
            + ". A DISH or a cuisine they name goes in verbatim instead - never "
            + "translate dishes into a diet or a cuisine label. "
            /* PM report 2026-12-14: "USER HAD MENTIONED COCONUT WATER AND
               NORMAL WATER TOO IN 'TELL ME ABIUT YOURSELF'. IT MUST BE
               DISPLAYED AS SELECTED HERE" - on the eating-preferences
               screen, whose own chips already include Coffee lover, Tea
               lover, Green tea and Black coffee. Drinks they name belong
               on that screen too; they went only to food_drink, so the
               screen never showed them. */
            + "A DRINK they name (coconut water, nimbu pani, plain water) goes in here "
            + "too, verbatim - this screen holds drinks as well, and food_drink keeps "
            + "its own answer. Empty if none stated.",
        },
        languages: {
          type: "array",
          /* NO enum (PM report 2026-12-14): "Hindi, Rajasthani, Tulu and
             English" came back as "English and Hindi" because the schema
             offered twelve languages and India has hundreds. The screen's
             own help says "type anything else you speak - Ally keeps your
             words", so the list was never the whole set. */
          items: { type: "string" },
          description:
            "Languages the person says they SPEAK, in their own words - any language, "
            + "not only these common ones: " + LANGUAGES.join("; ")
            + ". EVERY language they name goes in, including ones not on that list: "
            + "told \"Hindi, Rajasthani, Tulu and English\" you return all FOUR, not the "
            + "two you recognise. A language they only understand is NOT one they speak. "
            + "Empty if none named.",
        },
        food_drink: {
          type: ["string", "null"],
          description:
            "PREPOPULATED (PM 2026-12-18: a drink stated in Tell Me About " +
            "Yourself must fill this, or the drink screen arrives empty): ANY drink " +
            "they say they have, in their own words, with how they take it when " +
            "stated - 'filter coffee, no sugar', 'chai', 'fresh juice', 'plain water'. " +
            "'None' when they said they drink none of it. Null only when the answer " +
            "says nothing about drinks.",
        },
        /* PM 2026-12-03 ("MISTRAL_API_KEY was set yesterday. WHY WAS THE AI
           NOT CALLED"): these fields were never in the schema, so the model
           could not pin them even when it read them. Now it can propose,
           and sanitizeExtracted decides: a free-text claim counts only
           when the person's own words support it, marital status and
           gender only when the deterministic read agrees. */
        profession: {
          type: ["string", "null"],
          description: "Their work, in their own words from the answer (e.g. 'I work as a content writer'). Null if not said.",
        },
        interest_places: {
          type: "array",
          items: { type: "string", enum: [
            "art", "crafts", "dance", "music", "films", "reading",
            "yoga_meditation", "faith", "fitness", "swimming", "outdoors",
            "sports", "coffee_tea", "cooking",
          ] },
          /* PM 2026-12-14: "try to understand what the user said and map
             it with, do we find something similar in nearby areas ... AI
             MUST INTELLIGENTLY RECOMMEND." The reading is yours - you
             have her sentences, and no keyword rule may touch them (PM
             2026-12-04). What each tag then FETCHES is fixed in
             lib/rules.ts. */
          description:
            "What they said they LIKE or DO, as tags from this closed list, read from "
            + "anything in the answer - what they are passionate about, their weekends, "
            + "a free evening, what they drink. 'art' painting, sketching, drawing; "
            + "'crafts' stitching, knitting, pottery; 'dance'; 'music' singing or playing; "
            + "'films'; 'reading' books; 'yoga_meditation' they PRACTISE yoga or meditate; "
            + "'faith' they say they are religious or name their religion; 'fitness' gym or "
            + "working out; 'swimming'; 'outdoors' walking, trekking, nature; 'sports' any "
            + "sport they play or follow; 'coffee_tea' coffee, chai, green tea, matcha; "
            + "'cooking'. Several are fine. Empty when the answer says none - never a "
            + "guess, and never from a question that only ASKED about a topic. "
            /* PM report 2026-12-21: "tell why art places and yoga and
               meditation spots were added in profile". The person had
               answered the PERSONALITY question "an easy going person who
               is spiritual and God fearing" - and this description used to
               list 'spiritual' as a trigger for yoga_meditation outright,
               so the tag was pinned, the profile told them they liked
               yoga or meditation spots, and the curation went looking for
               studios. They had never mentioned either. */
            + "WHO SOMEONE IS IS NOT SOMEWHERE THEY GO. A word describing their "
            + "character, mood or beliefs - spiritual, God fearing, easy going, "
            + "simple, disciplined, creative - is not an activity and earns NO tag. "
            + "Tag what they say they DO or GO TO.",
        },
        household_needs: {
          type: "array",
          items: { type: "string", enum: ["pet", "older_adults", "children"] },
          /* PM 2026-12-14: "IF USER MOVED IN WITH PET SUCH AS DOG OR CAT
             OR BIRDS, THE CURATION RECOMMENDATION SHOULD INCLUDE PET
             RELATED STORES, CLINICS OR PLACES ... SIMILARLY IF USER
             MOVED WITH GRAND PARENTS ... SOMETHING RELEVANT FOR OLDER
             PEOPLE."

             The model reads the words and returns a CLOSED tag; what
             each tag means for curation is fixed in lib/rules.ts. No
             keyword rule may read a person's words (PM 2026-12-04), and
             a free-text household would be exactly that. */
          description:
            "WHO is in the household, from this closed list, only when the answer says: "
            + "'pet' an animal of any kind comes with them (a dog, a cat, birds, a rabbit); "
            + "'older_adults' parents, grandparents or other elderly people are coming or "
            + "already live with them; 'children' their own or other children are coming. "
            + "Empty when the answer names none. Never guess: a spouse is not children, and "
            + "a sibling is not an older adult.",
        },
        moved_for_who: {
          type: ["string", "null"],
          /* PM 2026-12-14: a person who moved because their PARENTS moved
             for work was asked "Would you prefer staying near your office
             or college?" - they have neither. They are preparing for UPSC
             and attend no college here. "AI must always read what the
             user said as the reason why he's moving."

             So whose move it is, is a fact in its own right, and the
             question that follows is framed from it. The spouse case was
             already handled by a chip; parents, a father, a fiance, an
             uncle were not, and could not be. */
          description:
            "WHOSE job or studies the move is for, when it is NOT their own, in their "
            + "own words and keeping their word for the person: \"my parents\", \"my father\", "
            + "\"my fiance\", \"my husband\", \"my wife\", \"my spouse\", \"my boyfriend\", "
            + "\"my girlfriend\", \"my partner\", \"my uncle\", \"my friend\". "
            /* PM 2026-12-14: she wrote "my FRIEND got a job here" and was
               never asked where that job is. Every example here was
               family or a partner, so a friend - or a flatmate, or a
               cousin - mapped to nothing, and the office question needs
               this field to apply at all. ANYONE counts. */
            + "ANYONE the person names, not only family or a partner: a friend, a "
            + "flatmate, a cousin, a colleague. Null when they moved for their "
            + "own job or studies, or when the answer names nobody.",
        },
        native_place_likes: {
          type: ["string", "null"],
          /* Starter 4, added 2026-12-13, had no field at all until now:
             "What I like most about my native place and {city} is ..."
             was asked, answered, and went nowhere (PM 2026-12-14 - the
             Profile's Likes row read "not set yet" for everyone). */
          description:
            "What they say they LIKE about their native place or the city they moved "
            + "from, in their own words (\"natural beauty\", \"the food\"). Null if not said.",
        },
        native_place: {
          type: ["string", "null"],
          /* "As they wrote it" was the defect (PM 2026-12-10): the screen is
             two dropdowns that hydrate by parsing "City, State", so a bare
             "Lucknow" or an "I'm from Kollam" left them with nothing to
             select. Asked for in that shape now, and normalised against the
             app's own lists on the way in either way. */
          description:
            "Where they are originally FROM, as \"City, State\" (e.g. \"Kollam, Kerala\"), "
            + "only if the answer says. Null otherwise.",
        },
        passion: {
          type: ["string", "null"],
          description: "What they are passionate about or do for fun, in their own words. Null if not said.",
        },
        weekends: {
          type: ["string", "null"],
          description: "How they spend weekends, in their own words. Null if not said.",
        },
        hopes: {
          type: ["string", "null"],
          description: "What they hope their stay here will be, in their own words. Null if not said.",
        },
        marital_status: {
          type: ["string", "null"],
          enum: [...chipsOf("marital_status"), null],
          description: "Only if the answer states it. Null otherwise.",
        },
        /* These ten were absent entirely until 2026-12-10, so the model had
           nowhere to pin them and the screens could NEVER come back filled
           in - the bulk of the PM's "pre-select every answer the user has
           already given". Every enum is read from the question catalogue
           with chipsOf(), so a chip added to a screen is extractable the
           same day and the two can no longer drift apart. */
        moved_from: {
          type: ["string", "null"],
          description:
            "Where they moved FROM, as \"City, State\" (e.g. \"Ambala, Haryana\"), "
            + "only if the answer says. Null otherwise.",
        },
        is_new: {
          type: ["string", "null"], enum: [...chipsOf("is_new"), null],
          description: "Whether they are new to the city, only if the answer says. Null otherwise.",
        },
        has_place: {
          type: ["string", "null"], enum: [...chipsOf("has_place"), null],
          description: "Whether they have found a long term place to stay, only if the answer says. Null otherwise.",
        },
        stay_length: {
          type: ["string", "null"], enum: [...chipsOf("stay_length"), null],
          description: "Whether the stay is long or short term, only if the answer says. Null otherwise.",
        },
        anchor_nearer: {
          type: ["string", "null"], enum: [...chipsOf("anchor_nearer"), null],
          description: "Whether they want to live near the office or college, only if the answer says. Null otherwise.",
        },
        anchor_address: {
          type: ["string", "null"],
          description: "The office or college NAME and address, in their own words, only if the answer gives one. Null otherwise.",
        },
        /* PM 2026-12-20: a home-schooled student was asked for a college
           address. Whether they GO OUT to a campus or office is the fact
           that decides whether an address exists to ask for. */
        anchor_goes_out: {
          type: ["string", "null"], enum: [...chipsOf("anchor_goes_out"), null],
          description:
            "Where their day happens: whether they travel to a campus or office, work from "
            + "home, have no fixed place at all, or DO NOT HAVE ONE HERE YET - ONLY when the "
            + "answer says so. Somebody who moved to LOOK for work (\"I am looking to find a "
            + "job here\", \"looking for full time work currently\") has no workplace to name, "
            + "and that is \"I don't have one here yet\". Home "
            + "schooling, online classes and fully remote work are from home; a freelancer "
            + "working out of cafes or clients' places has no fixed place. Never inferred "
            + "from a job title: freelancing says nothing either way, and an answer that "
            + "simply does not mention an office is not an answer that there is none. "
            + "Null otherwise.",
        },
        anchor_goes_out_grounds: {
          type: ["array", "null"], items: { type: "string" },
          description:
            "When anchor_goes_out says they work or study FROM HOME, or that they have NO "
            + "FIXED PLACE, the words from their "
            + "answer that say it, copied exactly. Null otherwise. Without it the from-home "
            + "reading is dropped, because it removes a question they would otherwise be asked.",
        },
        occupation: {
          type: "array", items: { type: "string", enum: chipsOf("occupation") },
          description:
            "What they do, from the list, ONLY when the answer SAYS it. Never inferred: "
            + "studying for an exam is not attending a college, and planning to work is not "
            + "working. Empty if the answer does not say.",
        },
        occupation_grounds: {
          type: "array", items: { type: "string" },
          /* PM report 2026-12-14: "IF USER DID NOT MENTION IN 'TELL ME
             ABOUT YOURSELF' THAT HE IS STUDENT, DO NOT SHOW STUDENT
             HERE." The person was preparing for UPSC and attends no
             college; the model read that as Student and the profile
             told them they were one.

             So the claim has to be GROUNDED, the way a follow-up
             already is: the words that say it, copied from the answer.
             sanitizeExtracted then checks the quote actually appears -
             which is verification, not a second opinion on what the
             words mean (PM rule 2026-12-04). */
          description:
            "The person's OWN WORDS from the answer that say what they do, copied verbatim "
            + "(e.g. \"i work as a teacher\"). Empty when the answer does not say what they "
            + "do - and then occupation must be empty too. Never paraphrase, never quote "
            + "words that are not in the answer.",
        },
        spend_max: {
          type: ["string", "null"],
          description: "The most they would spend at a time on food or coffee, digits only, only if the answer says an amount. Null otherwise.",
        },
        open_to_meet_note: {
          type: ["string", "null"],
          /* PM 2026-12-14, twice: "User had said she is open to meeting
             someone who can help her find job. BUT summary shows an
             incorrect info." The chips answer WHETHER and (sometimes)
             which gender; what she actually asked for - someone mature,
             someone who can help with interviews - had nowhere to go,
             so the only part of her answer Ally kept was the yes. */
          description:
            "WHO they would like to meet, in their own words, when the answer says more "
            + "than yes or no (\"someone who can guide me through interviews\", \"people "
            + "my age\"). Null when the answer is a plain yes or no.",
        },
        marital_note: {
          type: ["string", "null"],
          /* PM 2026-12-14: "User said she is single but committed. BUT
             summary says you are single." Three chips, and hers was
             two-thirds of one. */
          description:
            "What they said about being single or married, in their own words, when it is "
            + "more than the bare status (\"single but committed\", \"married, long "
            + "distance\"). Null when the answer is just single or married.",
        },
        open_to_meet: {
          type: ["string", "null"], enum: [...chipsOf("open_to_meet"), null],
          description:
            "Whether they are open to finding company, only if the answer says. "
            /* PM report 2026-12-14: she answered "yes, someone who is
               mature enough and can guide me through interview process"
               and was pinned "Yes, preferably women". Three of the four
               options name a gender, so a plain yes still had to pick
               one - and gender is the one thing Ally may never infer
               (constitution 3). */
            + "A GENDERED OPTION ONLY WHEN THEY NAME A GENDER. A plain yes, or a yes "
            + "with any other condition (\"someone who can guide me\", \"people my "
            + "age\"), is \"Yes, open to both\" - never a guess about who they meant. "
            + "Null otherwise.",
        },
        checkin_ok: {
          type: ["string", "null"], enum: [...chipsOf("checkin_ok"), null],
          description: "Whether Ally may check in, and how, only if the answer says. Null otherwise.",
        },
        helper_role: {
          type: ["string", "null"], enum: [...chipsOf("helper_role"), null],
          description: "Whether they would help newcomers, only if the answer says. Null otherwise.",
        },
        gender: {
          type: ["string", "null"],
          /* "Other" was missing here and in GENDER_ALLOWED while the screen
             has always offered it (PM report 2026-12-10) - the same defect
             as moved_reason: a chip the extraction could never produce, so
             anyone it fits was asked again for what they had already said. */
          enum: [...chipsOf("gender"), null],
          description: "How they'd like to be addressed, only if the answer states it. Null otherwise.",
        },
        /* The questions the model could NOT pin until 2026-12-07, so the
           person was asked again for something they had already written
           (PM reports: "User had informed earlier about weekday. It should
           appear here already written in textbox"; "Other details that user
           provided must be captured"). Each is free text or a closed list
           the UI already shows - no consent among them: open_to_meet,
           checkin_ok and helper_role stay user-answered, because rule 5
           needs an explicit yes and no free-text reading can give one. */
        weekdays: {
          type: ["string", "null"],
          description:
            "How they spend a typical WEEKDAY, in their own words, only if the answer says. Null otherwise.",
        },
        free_time: {
          type: ["string", "null"],
          description:
            "What they do with a free EVENING, in their own words, only if the answer says. Null otherwise.",
        },
        /* The reason for the move, as a CODE matching lib/types.ts's union
           and the profiles.moved_reason enum. The prompt has told the
           model to SKIP moved_reason since v9, but there was no field to
           pin it into - so its own rule ("the field goes WITH the skip or
           the answer is lost") was broken for this one key, and the
           reason was lost every time it was recognised. */
        moved_reason: {
          type: ["string", "null"],
          enum: ["job", "job_search", "transfer", "close_other", "study", "staycation",
                 "freelance", "medical", "homemaker", "other", null],
          /* One code per chip on the screen (PM report 2026-12-10). It used
             to offer four codes for six chips, and to describe 'other' as
             "including a spouse's or family's move" while the chip map
             sends a spouse's move to 'transfer' - so a staycation or a
             homemaker had nothing to return at all and the model honestly
             returned null, which preselects NOTHING. Each description now
             names the chip it lights. */
          description:
            "WHY they are moving, as a code, only if the answer says: " +
            "'job' their own job - a new one, or a transfer or posting that moved them " +
            "while they stayed with the same employer, " +
            /* PM 2026-12-21: "though he said he is looking for a job".
               He had written "I am looking to find a job here"; the
               nearest code was 'job', which says the job exists, so Ally
               went on to demand his office address - a mandatory
               question with no possible answer. */
            "'job_search' they came here TO LOOK for work, or to START SOMETHING OF " +
            "THEIR OWN, and have no workplace here yet (\"looking to find a job here\", " +
            "\"looking for full time work currently\", \"looking to find a job or start " +
            "something of my own\", \"to set up my own business\") - NOT 'job', which " +
            "means the job already exists and has an address, " +
            "'transfer' a SPOUSE's job moved them, " +
            /* PM 2026-12-14: "User had specified that she moved because
               her boyfriend found a job. That user input MUST BE SAVED."
               There were six codes for six chips and no code for a
               boyfriend, a parent or an uncle, so her answer mapped to
               nothing and the screen asked her again. */
            "'close_other' SOMEONE ELSE close to them moved for work - a " +
            "boyfriend, a girlfriend, a partner, a fiance, a parent, a sibling, a son, " +
            "a daughter, an uncle, a FRIEND, a flatmate, a cousin - anyone at all " +
            /* A spouse has its own code, so there is exactly one right
               answer for each person and no overlap to guess at (PM
               2026-12-14 has asked more than once that nothing in this
               prompt contradict anything else). */
            "except a husband or wife, who are 'transfer'. Put WHO in moved_for_who " +
            "either way, " +
            "'study' studies, including coaching or exam preparation, " +
            /* PM 2026-12-14 set the whole taxonomy; these two had no
               code, so somebody who moved for treatment or who is
               between jobs could only be filed under 'other'. */
            "'staycation' here on a staycation, travelling, or working remotely from " +
            "here for a while while staying with the same employer, " +
            "'freelance' freelancing or between jobs, " +
            "'medical' prolonged medical treatment, theirs or someone else's (put WHOSE " +
            "in moved_for_who), " +
            "'homemaker' a homemaker not working right now, " +
            "'other' any other reason. Null when the answer does not say.",
        },
        moved_with: {
          type: ["string", "null"],
          description:
            "WHO is moving with them, in their own words (\"my husband and kids\"), only if the answer says. Null otherwise.",
        },
        absolute_nos: {
          type: "array",
          items: { type: "string" },
          description:
            "Things they said they DISLIKE and never want suggested, each a short phrase in their own words. Empty if none stated.",
        },
        looking_for: {
          type: "array",
          items: { type: "string" },
          description:
            "What they are looking for here. Empty if none stated.",
        },
        meeting_people: {
          type: "array",
          items: { type: "string", enum: PERSONALITY_TYPES },
          description:
            "Personality descriptions from the list that the answer states about them. Empty if none.",
        },
        distress: {
          type: "boolean",
          description:
            "True only for a clear signal of real distress in the answer. " +
            "When true, every other field must be empty or null.",
        },
        /* The verdict on THIS answer, v17. Before it, a vague non-answer
           was indistinguishable from a real one: the live model read
           "its ok fine" for the weekend question, pinned it as the
           weekends VALUE, and wrote a follow-up that repeated the
           question word for word; and "asdkjh asdkjh zzz" produced no
           follow-up at all, so a person could advance on garbage
           (measured against the live call, 2026-12-06). The verdict
           makes the four cases the prompt already describes explicit in
           the OUTPUT, so code can act on them. */
        verdict: {
          type: "string",
          enum: ["complete", "partial", "vague", "silent"],
          description:
            "How well THIS answer answers THIS question. " +
            "'complete': a clear, sufficient answer to a question that has one answer. " +
            "'partial': the question can have MORE than one answer and the person gave some " +
            "of them - pin what they said, and ask for the REST. " +
            "'vague': they wrote something, but it does not answer the question (\"its ok fine\", " +
            "\"normal\", \"nothing much\"). " +
            "'silent': the answer says nothing about this question's topic, or is not language at " +
            "all (\"asdkjh zzz\", a mashed keyboard, a single punctuation mark). " +
            "For 'vague' and 'silent' every extracted field for THIS question MUST be null or " +
            "empty: a non-answer is never stored as the person's answer.",
        },
        follow_up: {
          type: ["string", "null"],
          description:
            "ONE short follow-up question in Ally's voice. " +
            "On 'partial': name what they DID say, then ask for what is missing - " +
            "\"Got biryani. What else do you usually eat?\" NEVER a deep-dive into the one " +
            "thing they named (not \"what kind of biryani?\"). " +
            "On 'vague' or 'silent': say plainly that it did not come through and ask for the " +
            "answer in different words - \"I didn't quite catch that - what do you actually end " +
            "up doing on a Saturday?\" It must NEVER restate the question as written; " +
            "rephrasing the question alone counts as restating it. " +
            "On 'complete': null. " +
            "Never a question about health, religion or caste, and never about a field the " +
            "person has already answered (see 'What the person has already told Ally').",
        },
        learned: {
          type: ["string", "null"],
          description:
            "In your own words, the ONE thing this answer told you about its question - " +
            "\"she naps on weekends\", \"she works from home\". Null ONLY when the answer told " +
            "you nothing at all (\"its ok fine\", \"normal\", a mashed keyboard). If you can " +
            "finish \"she told me that ...\" with anything, write it here; an answer you can " +
            "summarise is not a vague one.",
        },
        follow_up_grounds: {
          type: "array",
          items: { type: "string" },
          description:
            "The exact items follow_up refers BACK to, copied VERBATIM from the person's " +
            "words or from 'What the person has already told Ally'. Never a paraphrase. " +
            "Empty when the follow-up refers back to nothing - and then the follow-up may " +
            "NOT say \"other\", \"else\", \"besides\" or \"more\". Every item is verified " +
            "against what is actually stored; a follow-up whose grounds cannot be found is " +
            "discarded and nothing is asked.",
        },
        skip_questions: {
          type: "array",
          items: { type: "string" },
          description:
            "Keys from 'Questions Ally may ask next' that are already answered or irrelevant " +
            "to this person (instruction 6's screen). Empty when none. Never a mandatory " +
            "question, never a key not in the list.",
        },
      },
      required: [
        "home_area", "food_veg", "languages", "food_drink",
        "profession", "native_place", "passion", "weekends", "hopes",
        "marital_status", "gender",
        "weekdays", "free_time", "moved_reason", "moved_with", "absolute_nos", "looking_for", "meeting_people",
        /* The twelve fields added 2026-12-11 were declared as properties
           but never listed here, and a non-required field is one the
           model is free to leave out altogether rather than send as
           null. That is the SAME defect the PM reported as "16 missing
           schema fields": the field exists, the sanitizer handles it,
           the notice has a line for it, and the model simply never
           emits it. Every property is required; "not said" is null. */
        "moved_for_who", "occupation_grounds", "household_needs", "interest_places",
        "open_to_meet_note", "marital_note",
        "native_place_likes", "moved_from", "is_new", "has_place", "stay_length",
        "anchor_nearer", "anchor_address", "anchor_goes_out", "anchor_goes_out_grounds",
        "occupation", "spend_max",
        "open_to_meet", "checkin_ok", "helper_role",
        "distress", "verdict", "learned", "follow_up", "follow_up_grounds", "skip_questions",
      ],
      additionalProperties: false,
    },
  };
}

/* The system message is the COMPOSED prompt (lib/prompts/): the versioned
   onboarding-clarifier file with the shared guardrail and voice blocks
   filled in, per PRD 12.3 and 12.6. If any prompt file is unreadable, the
   compose call throws here and the route returns the empty result — a
   half-prompt is never sent to the model, and nothing is read by rules
   instead (PM rule 2026-12-04). */
let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt();
  return composedPrompt;
}

/** The empty result returned when the review cannot answer (no key, a
    timeout, a refusal, an off-spec reply). PM rule 2026-12-04 ("REMOVE
    DETERMINISTIC LAYER DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD
    BE FLLOWED IN ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD
    BE FOLLOWED IN SUGGESTING NEXT OR LATER QUESTIONS"): no deterministic
    pass reads the answer instead, so nothing is pinned, no follow-up is
    asked and no question is skipped. The answer is stored as written. */
function noneResult(): ClarifyResult {
  return { extracted: {}, followUp: null, source: "none" };
}

/** Calls Mistral chat completions with the strict schema. Throws on any
    failure; the caller then returns the empty result (there is no
    deterministic fallback any more). Nothing here is trusted until
    sanitizeExtracted has seen it. */
/** What the person already told Ally, as short "key: value" lines — the
      context instruction 5 binds the follow-up to. Only what exists, only
      short values (long free text stays in its own answer line), capped, so
      the call stays small (PRD 12.7). */
function answeredContext(answers: Answers, exceptKey: string): string {
  return Object.entries(answers)
    .filter(([k, v]) => k !== exceptKey && v && v.length <= 80)
    .slice(0, 12)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

/* PM bug report 2026-12-04 (dev-server log, verbatim: "clarify: Mistral
   failed for question about_you - ReferenceError: areaNames is not
   defined; nothing was pinned, NO follow-up was asked and NO question
   was skipped"): callMistral used areaNames in two places (the areas
   list in the user message, the home_area enum in the schema) without
   receiving it - the name only existed as POST's local and
   extractionSchema's parameter. Every review call threw, so nothing
   was ever pinned and no question was ever skipped in that session.
   The list is now passed in, warm from the same areas fetch POST
   does; nothing else reads it. */
async function callMistral(
  questionKey: string, prompt: string, answer: string, answers: Answers, upcoming: UpcomingQuestion[],
  areaNames: string[]
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        /* 400 was enough while every list field was a closed enum and the
           reply was a handful of short labels. With the person's OWN words
           coming back for food and languages (2026-12-14) a full answer
           overran it, and a truncated reply is not a reply: JSON.parse
           threw and EVERY field was lost at once, silently, for the whole
           answer. Raised with room to spare - the cost of a few hundred
           tokens is nothing against losing a person's entire profile. */
        max_tokens: 1200,
        messages: [
          { role: "system", content: systemPrompt() },
          {
            role: "user",
            content:
              `The question was (key ${questionKey}): "${prompt}"\n\n` +
              `Areas Ally stores: ${areaNames.join(", ")}\n` +
              `Eating preferences Ally stores: ${EATING_PREFERENCES.join(", ")}\n` +
              `Languages Ally stores: ${LANGUAGES.join(", ")}\n\n` +
              /* Instruction 5's context: the follow-up must not contradict
                 or re-ask any of this; a question about anything this
                 context already answers is dropped server-side, so
                 returning it only wastes the call. */
              (answeredContext(answers, questionKey)
                ? `What the person has already told Ally:\n${answeredContext(answers, questionKey)}\n\n`
                : "") +
              /* Instruction 6's screen: the wired questions that would come
                 next, each evaluated before it is shown. */
              (upcoming.length
                ? `Questions Ally may ask next (key — question):\n${upcoming.map((u) => `${u.key} — ${u.prompt}`).join("\n")}\n\n`
                : "") +
/* The guided Tell Me About Yourself blob is one answer of 17 numbered
                 lines and can run past 2000 chars. Truncating it silently
                 drops every topic past the cut - those fields are never
                 extracted, never skipped, and their questions resurface
                 right after the screen that answered them (2026-12-15).
                 The cap stays, but high enough for a full guided answer. */
              /* WHICH SENTENCE FILLS WHICH FIELD, from the app's own table.
              
                 PM report 2026-12-21: "What are you passionate about?"
                 was asked again, on its own screen, by somebody who had
                 answered it in Tell Me About Yourself. Measured against
                 the live model: `passion` came back null, and
                 skip_questions named `free_time` instead.
              
                 The two starters collide in English. free_time's is "A
                 free evening for me is "; passion's is "In MY FREE TIME
                 I'm into ". Reading only the words, the passion answer
                 belongs to free_time - which is a fair reading of the
                 sentence and the wrong field, so the passion question
                 came back and the free-time one did not.
              
                 Generated from ABOUT_YOU_CHIPS, so the screen's wording
                 and this list can never drift. Handing the model the
                 app's own mapping is not a deterministic read of the
                 person's words (PM rule 2026-12-04) - it is telling the
                 reader what the form it is reading actually is. */
              (questionKey === "about_you"
                ? "Each numbered line is a SENTENCE STARTER Ally typed, and the "
                  + "person's answer follows it - on the same line after the three "
                  + "dots when they TYPED it, or on the line (or lines) underneath "
                  + "when they SPOKE it. Attribute every answer to the field of the "
                  + "starter above it, from this list, never from how the sentence "
                  + "sounds:\n"
                  + aboutYouChipsInOrder()
                      .map((c) => `  "${c.seed.trim()}..." -> ${c.key}`).join("\n")
                  + "\n\n"
                : "") +
              `The person's answer:\n"""${answer.slice(0, 8000)}"""`,
          },
        ],
        response_format: { type: "json_schema", json_schema: extractionSchema(areaNames) },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
    /* A refusal can come back as a stop reason with no usable content: treat
       it as a failure, not as an answer. */
    if (choice?.stop_reason === "refusal" || !choice?.message?.content) throw new Error("no content");
    return JSON.parse(choice.message.content);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  /* Signed in first. PM 2026-12-08, found in an end-to-end sweep: this
     route answered with NO SESSION COOKIE, and it spends money on every
     call - a Mistral completion. An endpoint that
     anyone who can reach the host may call in a loop is a quota drain
     and, for a route that reads free text, an open model proxy.

     Every caller is already behind a session: this is reached from
     onboarding and the review screen, both of which require one, so
     nothing legitimate is turned away. */
  await requireUser();
  let body: { key?: string; prompt?: string; answer?: string; answers?: Answers; upcoming?: UpcomingQuestion[] };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  /* Free text can name any area of the city; the runtime list is what
     validates those names, so it is warm before any rule reads. */
  await areas.getAreas();
  const areaNames = knownAreaNames();

  const questionKey = body.key ?? "";
  const prompt = body.prompt ?? "";
  const answer = (body.answer ?? "").trim();
  const answers: Answers = body.answers ?? {};

  /* Nothing to read: no answer. */
  if (!answer) return Response.json(noneResult());

  /* No key: no review happens, and no deterministic pass exists to read
     the answer instead (PM rule 2026-12-04). */
  if (!apiKey()) return Response.json(noneResult());

  try {
    const raw = await callMistral(questionKey, prompt, answer, answers, body.upcoming ?? [], areaNames);
    /* Real distress (PRD 8.6): report it, ask nothing, extract nothing.
       The page shows the helplines; the flow carries on gently. */
    if ((raw as Record<string, unknown>).distress === true) {
      const escalated: ClarifyResult = { extracted: {}, followUp: null, source: "mistral" };
      return Response.json({ ...escalated, distress: true });
    }
    /* PM rule 2026-12-04 ("REMOVE DETERMINISTIC LAYER DURING ONBOARDING"):
       the model's reading is the ONLY reading. sanitizeExtracted is
       storage hygiene (option-list validation, caps, markup stripping),
       never a second, deterministic opinion on the person's words. */
    const extracted = sanitizeExtracted(raw, answers, answer);
    /* The model's follow-up, as written. PM rule 2026-12-04 ("NO
       DETERMINISTIC RULE SHOULD BE FOLLOWED IN SUGGESTING NEXT OR LATER
       QUESTIONS"): no deterministic gate (followUpAskable,
       reAsksAnswered) judges the question any more — the schema and the
       prompt's own instructions bind the model, and the model's wording
       stands. Only markup is stripped and the text capped. When the
       model writes none, nothing is asked; there is no deterministic
       stand-in. */
    const followUpText =
      typeof (raw as Record<string, unknown>).follow_up === "string"
        ? String((raw as Record<string, unknown>).follow_up)
            .replace(/[<>`*_]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 160)
        : "";
    /* PM report 2026-12-07: a follow-up may not assert a history the
       person does not have ("Any OTHER areas you're considering?" to
       someone never asked about areas). groundFollowUp checks the
       model's own claim against what she actually said and drops the
       question when it cannot be traced - see lib/clarify.ts for why
       this is constitution rule 1, not a deterministic question rule. */
    const grounds = Array.isArray((raw as Record<string, unknown>).follow_up_grounds)
      ? ((raw as Record<string, unknown>).follow_up_grounds as unknown[]).map((g) => String(g))
      : [];
    const said = [answer, ...Object.values(answers).filter((v): v is string => typeof v === "string" && v.length > 0)];
    /* And a follow-up may not be a wired question reworded (PM
       2026-12-07: the food_drink question shown as "One more thing" to
       someone who had just said she drinks fresh fruit juice). */
    const wired = QUESTIONS.map((q) => q.prompt);
    const followUp: FollowUp | null = duplicatesWiredQuestion(followUpText, wired)
      ? null
      : groundFollowUp(followUpText, grounds, said);
    if (followUpText && !followUp) {
      console.warn(`clarify: follow-up DISCARDED for question ${questionKey || "(none)"} - "${followUpText}" (grounds: ${JSON.stringify(grounds)}) refers to something the person never said; nothing was asked (PM 2026-12-07)`);
    }
    /* THE VERDICT, CHECKED AGAINST THE MODEL'S OWN WORDS.
     *
     * PM 2026-12-07, twice: "I usually sleep a lot" and "I like to just
     * take a nap" were called vague, which holds the screen and refuses
     * to let her past a question she has answered.
     *
     * Three prompt versions did not settle it. Measured over six live
     * runs each, v26 still called them vague 2/6 and 3/6 of the time:
     * mistral-small is simply not reliable on this judgement, and more
     * prompt wording was not going to make it so.
     *
     * So the app checks the model against ITSELF. It is asked to write,
     * in its own words, the one thing the answer told it. If it can -
     * "she naps on weekends" - then the answer said something, and a
     * "vague" verdict contradicts the model's own summary. The summary
     * wins, because it is the harder thing to produce.
     *
     * This reads the MODEL'S output, never her words, so PM rule
     * 2026-12-04 is untouched - the same justification as the follow-up
     * grounds check. It can only ever downgrade a NON-answer to an
     * answer; nothing here can turn a real answer into a vague one. */
    const learned = typeof (raw as Record<string, unknown>).learned === "string"
      ? String((raw as Record<string, unknown>).learned).trim()
      : "";
    const saidVague = verdictOf(raw) === "vague" || verdictOf(raw) === "silent";
    const contradicted = saidVague && learned.length > 0;
    if (contradicted) {
      console.warn(`clarify: verdict "${verdictOf(raw)}" OVERRIDDEN for ${questionKey || "(none)"} - the model also wrote learned="${learned}", so the answer said something (PM 2026-12-07)`);
    }

    /* PM 2026-12-18: a junk or non-answer ("test test", "ABC", "XYZ...",
       spoken or typed) must re-ask its wired question after Next. On a
       vague/silent verdict the model may still name skip_questions - that
       is now dropped: nothing pinned, nothing skipped, so the question
       comes back in the flow. The contradicted case keeps its partial. */
    const nonAnswer = (verdictOf(raw) === "vague" || verdictOf(raw) === "silent") && !contradicted;
    const result: ClarifyResult = {
      extracted: nonAnswer ? {} : extracted,
      followUp,
      verdict: contradicted ? "partial" : verdictOf(raw),
      source: "mistral",
      /* A PINNED field answers its own question.
       *
       * PM 2026-12-08, four reports of one shape: "I am a home maker and
       * I moved due to spouse's work must have been pre selected since
       * user already provided these responses in 'tell me about
       * yourself'", and the same for who she is moving with, her native
       * place, and what she is passionate about.
       *
       * The pins and the skips are TWO SEPARATE outputs of one model
       * call, and nothing made them agree. The model can read "I am a
       * homemaker", pin profession, and simply not name occupation in
       * skip_questions - and then the flow asks her what she does,
       * immediately after noting that she told it.
       *
       * They cannot disagree now: whatever was pinned is added to the
       * skip list before it is validated. validSkips still has the last
       * word, so this can never skip a mandatory question, never skip
       * one of the five LIST questions (the biryani rule - a partial
       * answer pins but never skips), and never name a question that
       * is not actually coming up. */
      skip: nonAnswer
        ? []
        : validSkips(
            [
              ...(Array.isArray((raw as Record<string, unknown>).skip_questions)
                ? ((raw as Record<string, unknown>).skip_questions as unknown[])
                : []),
              ...Object.keys(extracted),
            ],
            body.upcoming ?? [],
          ),
    };
    return Response.json(result);
  } catch (e) {
    /* Timeout, bad status, refusal, malformed JSON: the person should never
       see a failure, so the deterministic pass answers instead. But the
       dev server log says WHICH failure it was (never the key): a key that
       is set and silently falling back looks exactly like no key at all,
       and "isn't AI evaluating my answers?" cannot be answered from the
       outside (PM 2026-12-03). */
    console.warn(`clarify: Mistral failed for question ${questionKey || "(none)"} - ${
      e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    }; nothing was pinned, NO follow-up was asked and NO question was skipped (PM rule 2026-12-04: no deterministic layer during onboarding)`);
    return Response.json(noneResult());
  }
}
