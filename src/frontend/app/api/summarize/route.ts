/* ---------------------------------------------------------------------------
   POST /api/summarize — the LIVE half of the profile-writer call.

   The person finished onboarding; Ally writes the two summaries ("How Ally
   sees you", private, and "What others would see", public) from the
   confirmed answers. The deterministic composition (lib/profileText.ts) has
   always done this; this route adds the model path, under the repo's
   standing pattern (the schematic map when the Maps key is absent):

   - MISTRAL_API_KEY set: the answers go to Mistral chat completions with
     the PROFILE_WRITER_PROMPT (PRD 12.3, composed with the shared
     guardrail and voice blocks) and a STRICT JSON schema, and the reply
     is funnelled through sanitizeSummaries — the model proposes, the
     rules decide.
   - No key, a timeout, a refusal, or an off-spec reply: the deterministic
     composition answers instead. Same response shape, same guarantees,
     so the demo works offline and the tests stay deterministic.

   WHAT IS SENT TO THE MODEL: the person's own onboarding answers — nothing
   else. Never other people's data, never the store.
   The person still edits both texts on the review screen, and nothing is
   SAVED until "Looks right" (R-04) posts to /api/onboarding/complete; this
   route only writes words for them to check.
   --------------------------------------------------------------------------- */

import { requireUser } from "@/lib/session";
import * as persist from "@/lib/persist";
import { currentAccount } from "@/lib/session";
import { backfillFromBlob } from "@/lib/profileText";
import { composeSystemPrompt, PROFILE_WRITER_PROMPT } from "@/lib/prompts/compose";
import { rulesSummaries, sanitizeSummaries, type Summaries } from "@/lib/summarize";

/** Server-only env (PRD 10.1: the key never reaches the browser; the
    shipped product moves this call to the app server). */
/* Read PER REQUEST, not at module load: in `next dev` the env files are
   read when the server starts, and a module-level const froze whatever
   was there then - a key added to .env.local afterwards stayed invisible
   until a full restart, and the log said "Mistral off" with the key on
   disk (2026-12-15). Server-only: never NEXT_PUBLIC_. */
function apiKey(): string {
  return process.env.MISTRAL_API_KEY?.trim() || "";
}
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 12000;

function writerSchema() {
  return {
    name: "profile_writer",
    schema: {
      type: "object",
      properties: {
        summary_private: {
          type: "string",
          description:
            '"How Ally sees you" — to the person, complete natural sentences, ' +
            "every sentence on its own line (a single \\n after each sentence, a blank line " +
            "between themes, PM rule 2026-12-09), at most 4000 characters. Built only " +
            "from the answers in this message.",
        },
        summary_public: {
          type: "string",
          description:
            "The person's own first-person voice, one flowing paragraph, at most 300 " +
            "characters. Nothing private: no age group, marital status, native place, " +
            "check-in consent, spend, absolute nos, phone, email or exact address.",
        },
        distress: {
          type: "boolean",
          description:
            "True only if an answer carries a clear signal of real distress. When true, " +
            "the app holds the writing and escalates instead.",
        },
      },
      required: ["summary_private", "summary_public", "distress"],
      additionalProperties: false,
    },
  };
}

let composedPrompt: string | null = null;
function systemPrompt(): string {
  if (composedPrompt === null) composedPrompt = composeSystemPrompt(PROFILE_WRITER_PROMPT);
  return composedPrompt;
}

/** The answers as short lines, capped, so the call stays small (PRD 12.7).
    Only what the person answered; unanswered questions are absent, so the
    model cannot even see a gap to fill. */
function answerLines(answers: Record<string, string>): string {
  return Object.entries(answers)
    .filter(([, v]) => v && v.trim())
    .slice(0, 30)
    .map(([k, v]) => `${k}: ${v.slice(0, 400)}`)
    .join("\n");
}

async function callMistral(answers: Record<string, string>): Promise<unknown> {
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
        max_tokens: 900,
        messages: [
          { role: "system", content: systemPrompt() },
          {
            role: "user",
            content:
              "The person's confirmed onboarding answers (key: value; use ONLY these " +
              "and nothing else):\n\n" +
              answerLines(answers),
          },
        ],
        response_format: { type: "json_schema", json_schema: writerSchema() },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`mistral ${res.status}`);
    const data = await res.json();
    const choice = data?.choices?.[0];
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
  let body: { answers?: Record<string, string> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  /* PM 2026-12-23: facts answered only inside the Tell Me About Yourself
     blob are backfilled into the structured fields first, so the model sees
     them as answers (and the dedupe rule has real data, not an empty field). */
  const answers = backfillFromBlob(body.answers ?? {});
  if (typeof answers !== "object" || Array.isArray(answers))
    return Response.json({ error: "bad request" }, { status: 400 });

  /* PM 2026-12-24: the generated summaries are persisted AS A DRAFT the
     moment they exist (profile_history, source ai_draft) - the profiles row
     stays unconfirmed until "Looks right", so an abandoned browser still
     resumes at this review screen after login. Flushed with a short bound so
     a cold lambda cannot lose it. */
  const account = await currentAccount();
  const answerWith = async (result: Summaries): Promise<Response> => {
    if (account && result.summaryPrivate && result.summaryPublic) {
      persist.mirror(() => persist.persistProfileDraft(account.userId, result.summaryPrivate, result.summaryPublic));
      await persist.mirrorIdle(1500);
    }
    return Response.json(result);
  };

  /* No key (the default, and the offline demo): the deterministic
     composition, exactly as the review screen always had it. */
  if (!apiKey()) return answerWith(rulesSummaries(answers));

  try {
    const raw = await callMistral(answers);
    /* Real distress (PRD 8.6): hold the writing, escalate. The person's own
       answers still compose deterministically if the app shows summaries at
       all — the model wrote nothing worth keeping in that moment. */
    if ((raw as Record<string, unknown>).distress === true) {
      return answerWith({ ...rulesSummaries(answers), distress: true } as Summaries);
    }
    const sanitized = sanitizeSummaries(raw, answers);
    /* Off-spec: the deterministic composition answers instead. The person
       should never see a failure, and never see unjudged model text. */
    const result: Summaries = sanitized ?? rulesSummaries(answers);
    return answerWith(result);
  } catch {
    return answerWith(rulesSummaries(answers));
  }
}

/** GET /api/summarize — the latest UNAPPROVED AI draft for this account, so
 *  the review screen can re-open with the persisted words after a reload or
 *  a cold lambda, without re-running the model. Null when there is none. */
export async function GET() {
  const account = await currentAccount();
  if (!account) return Response.json({ draft: null });
  const draft = await persist.fetchLatestProfileDraft(account.userId);
  return Response.json({ draft });
}
