/* ---------------------------------------------------------------------------
   POST /api/clarify — the LIVE half of the onboarding clarifier.

   The person answered a free-text question; Ally reads the answer back for
   the structured fields it can fill (an area, eating preferences, languages,
   how they take their coffee) and, if the answer only half-says something
   the coverage rule is about to skip, writes ONE deep-dive question about
   exactly that gap.

   TWO SOURCES, ONE CONTRACT:
   - MISTRAL_API_KEY set: the answer goes to Mistral chat completions with a
     STRICT JSON schema (the model may only name values from the same option
     lists the UI shows), and the reply is funnelled through
     sanitizeExtracted, which keeps what matches a stored option exactly and
     drops everything else. The model proposes; the rules decide.
   - No key, a timeout, a refusal, or an off-spec reply: the deterministic
     pass in lib/clarify.ts answers instead. Same response shape, same
     guarantees. This is the repo's standing pattern (the schematic map when
     the Maps key is absent), so the demo works offline and the tests stay
     deterministic: they test the rules path, and the model path inherits
     the same sanitizer.

   WHAT IS SENT TO THE MODEL: the question's prompt, the answer, and the
   option lists — nothing else. Never other people's data, never the whole
   answer set. The prompt carries Ally's privacy rule as a hard instruction:
   no questions about health, religion, caste or anything the PRD forbids,
   and the model is told to return null rather than guess.
   --------------------------------------------------------------------------- */

import {
  EATING_PREFERENCES, LANGUAGES, type Answers,
} from "@/lib/onboarding";
import { composeSystemPrompt } from "@/lib/prompts/compose";
import * as areas from "@/lib/areas";
import {
  followUpAskable, knownAreaNames, mergeExtractions, reAsksAnswered, sanitizeExtracted, extractFields, validSkips,
  type ClarifyResult, type FollowUp, type UpcomingQuestion,
} from "@/lib/clarify";

/** Server-only env: never NEXT_PUBLIC_, so the key never reaches the browser
    (PRD 10.1: the web tier "never calls an AI model directly and holds no
    secret keys" — the shipped product moves this call to the app server;
    this route is that call's demo-shaped stand-in on the Next.js server). */
const API_KEY = process.env.MISTRAL_API_KEY?.trim() || "";
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";

/* Say it once, where the dev server log is already being read (the same
   pattern as the supabase mirror): a key that is set but silently failing
   is indistinguishable from no key at all (PM 2026-12-03: "MISTRAL_API_KEY
   is already set" - the question became WHICH path actually runs). */
if (process.env.NEXT_RUNTIME || process.env.NODE_ENV === "development" || process.env.NODE_ENV === "production") {
  console.log(API_KEY ? `clarify: Mistral live (${MODEL}, both passes merged)` : "clarify: Mistral off - MISTRAL_API_KEY is not set; the deterministic pass reads every answer");
}
const TIMEOUT_MS = 8000;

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
          items: { type: "string", enum: EATING_PREFERENCES },
          description: "Eating preferences the answer states. Empty if none stated.",
        },
        languages: {
          type: "array",
          items: { type: "string", enum: LANGUAGES },
          description: "Languages the person says they speak. Empty if none named.",
        },
        food_drink: {
          type: ["string", "null"],
          description: "How they take their coffee or tea, in their words. Null if not said.",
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
        native_place: {
          type: ["string", "null"],
          description: "Where they are originally from, as they wrote it ('Lucknow'). Null if not said.",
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
          enum: ["Single", "Married", "Prefer not to say", null],
          description: "Only if the answer states it. Null otherwise.",
        },
        gender: {
          type: ["string", "null"],
          enum: ["Woman", "Man", "Prefer not to say", null],
          description: "How they'd like to be addressed, only if the answer states it. Null otherwise.",
        },
        distress: {
          type: "boolean",
          description:
            "True only for a clear signal of real distress in the answer. " +
            "When true, every other field must be empty or null.",
        },
        follow_up: {
          type: ["string", "null"],
          description:
            "ONE short follow-up question in Ally's voice about the single most useful " +
            "detail the answer left out (a stay with no area, food with no veg/non-veg stance, " +
            "a drink with no style). Null when the answer is complete enough. Never a question " +
            "about health, religion or caste, and never about a field the person has already " +
            "answered (see 'What the person has already told Ally') - duplicates are dropped.",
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
        "distress", "follow_up", "skip_questions",
      ],
      additionalProperties: false,
    },
  };
}

/* The system message is the COMPOSED prompt (lib/prompts/): the versioned
   onboarding-clarifier file with the shared guardrail and voice blocks
   filled in, per PRD 12.3 and 12.6. If any prompt file is unreadable, the
   compose call throws here and the route falls back to the deterministic
   pass — a half-prompt is never sent to the model. */
let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt();
  return composedPrompt;
}

/** The deterministic answer, in the same shape as the model's.
    PM rule 2026-12-04 ("NO QUESTION SHOULD BE DETERMINISTIC FOLLOWUP.
    ENSURE THAT EVERY QUESTION AND ANSWER IS REVIEWED BY AI BEFORE THE NEXT
    QUESTION OR LATER QUESTION OR FOLLOW UP QUESTION SURFACES."): the rules
    pass PINS fields, it never asks a question. The followUp is always
    null here — only the model's review (below) may surface a follow-up. */
function rulesResult(questionKey: string, answer: string, answers: Answers): ClarifyResult {
  void questionKey;
  const extracted = extractFields(answer, answers);
  return { extracted, followUp: null, source: "rules" };
}

/** Calls Mistral chat completions with the strict schema. Throws on any
    failure; the caller falls back to the rules. Nothing here is trusted
    until sanitizeExtracted has seen it. */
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

async function callMistral(
  questionKey: string, prompt: string, answer: string, answers: Answers, upcoming: UpcomingQuestion[]
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 400,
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
              `The person's answer:\n"""${answer.slice(0, 2000)}"""`,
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

  /* Nothing to read: no answer, or a question Ally never asks in free text. */
  if (!answer) return Response.json(rulesResult(questionKey, "", answers));

  /* No key (the default, and the offline demo): the deterministic pass. */
  if (!API_KEY) return Response.json(rulesResult(questionKey, answer, answers));

  try {
    const raw = await callMistral(questionKey, prompt, answer, answers, body.upcoming ?? []);
    /* Real distress (PRD 8.6): report it, ask nothing, extract nothing.
       The page shows the helplines; the flow carries on gently. */
    if ((raw as Record<string, unknown>).distress === true) {
      const escalated: ClarifyResult = { extracted: {}, followUp: null, source: "mistral" };
      return Response.json({ ...escalated, distress: true });
    }
    /* PM question 2026-12-03: BOTH passes run, never just the model's.
       The model's structured picks are validated by sanitizeExtracted;
       the deterministic pass pins the free-text fields the schema does
       not carry (profession, passion, native place, ...). Merged, the
       rules win any key both claim - the model adds, it never
       overwrites. Without this, enabling the model would LOSE every
       free-text pin the keyword read would have caught. */
    const extracted = mergeExtractions(
      sanitizeExtracted(raw, answers, "mistral", answer),
      extractFields(answer, answers),
    );
    /* The model's follow-up, only if it is a short plain sentence a person
       can answer in a few typed words. Anything longer than two sentences
       is off-spec, and anything that tells them to pick or select from a
       list describes a form this card never shows (followUpAskable) — both
       are dropped. PM rule 2026-12-04 ("NO QUESTION SHOULD BE DETERMINISTIC
       FOLLOWUP."): there is NO deterministic stand-in for a dropped or
       failed follow-up; when the model does not write one, nothing is
       asked. The wired questions carry the flow. */
    const asked = typeof (raw as Record<string, unknown>).follow_up === "string";
    const followUpText = asked
      ? String((raw as Record<string, unknown>).follow_up)
          .replace(/[<>`*_]/g, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 160)
      : "";
    /* PM request 2026-12-03: never a duplicate follow-up. The model's
       question is dropped when it asks about a field the answers already
       hold. PM rule 2026-12-04: a dropped follow-up is never replaced by a
       deterministic one — when the model does not write one, nothing is
       asked. */
    const usable =
      followUpAskable(followUpText) &&
      followUpText.split(/[.?!]/).filter((s) => s.trim()).length <= 2 &&
      !reAsksAnswered(followUpText, answers);
    const followUp: FollowUp | null = usable
      ? { gap: "model", prompt: followUpText, help: "From what you wrote — one detail Ally couldn't quite make out." }
      : null;
    const result: ClarifyResult = {
      extracted,
      followUp,
      source: "mistral",
      skip: validSkips((raw as Record<string, unknown>).skip_questions, body.upcoming ?? [], answer),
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
    }; the rules pass pinned fields, and NO follow-up question was asked (PM rule 2026-12-04: no deterministic follow-up)`);
    return Response.json(rulesResult(questionKey, answer, answers));
  }
}
