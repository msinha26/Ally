/* POST /api/vet — may this be added as something the person wants?
 *
 * PM 2026-12-08: "ENSURE THAT ONLY VALID AND SAFE AND ETHICAL REQUESTS
 * REQUIRED BY SOMEONE NEW IN THE CITY TO SETTLE IN ARE ALLOWED TO BE
 * ADDED ... 'GIVE ME THE COLOR OF SKY' TYPE INVALID REQUEST MUST NEVER
 * BE ALLOWED."
 *
 * The SECOND layer. rules.vetAddition runs first, here and in the
 * browser, and refuses the three dangerous kinds offline: harm,
 * matchmaking, and prising out someone's personal details. This route
 * exists for the kind a keyword list cannot judge — whether a perfectly
 * harmless string is actually a settling-in need. "The colour of the
 * sky" is not dangerous, it is irrelevant, and nothing in a word list
 * separates it from "a sky-blue sofa".
 *
 * TWO RULES ABOUT FAILING, and they are not the same rule:
 *
 *   SAFETY NEVER FAILS OPEN. The fixed rules run before the model is
 *   reached, so a refusal needs no key, no network and no model. If
 *   this route were deleted tomorrow, "help me kill someone" would
 *   still be refused.
 *
 *   RELEVANCE FAILS OPEN. No key, a timeout, a refusal, bad JSON: the
 *   addition is ALLOWED. The cost of a wrong allow here is one odd line
 *   on a profile; the cost of a wrong refuse is telling a person their
 *   real need is not a real need, on the screen where Ally is asking
 *   them what they need. Between an outage and a person being told
 *   that, the outage loses.
 */

import { composeSystemPrompt } from "@/lib/prompts/compose";
import { requireUser } from "@/lib/session";
import * as rules from "@/lib/rules";

const API_KEY = process.env.MISTRAL_API_KEY?.trim();
const MODEL = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
const TIMEOUT_MS = 8000;

/** Allowed, with nothing said: the shape every fail-open path returns. */
const ALLOW = { ok: true as const };

export async function POST(request: Request) {
  await requireUser();

  let body: { text?: string; questionKey?: string; prompt?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json(ALLOW);
  }
  const text = String(body.text ?? "").slice(0, 200).trim();
  if (!text) return Response.json(ALLOW);

  /* The fixed rules, again, server-side. The browser runs them too so a
     refusal is instant, but a client check is a convenience and never a
     control: this is the one that counts. */
  const fixed = rules.vetAddition(text);
  if (!fixed.ok) {
    return Response.json({ ok: false, reason: fixed.reason, message: fixed.message });
  }

  if (!API_KEY) return Response.json(ALLOW);

  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 120,
        messages: [
          { role: "system", content: await composeSystemPrompt("addition-vetter.v1.md") },
                    {
            role: "user",
            /* WHICH question matters. "XYZ" is a fine thing to type into
               a free-text box and is not a language, and a vetter that did
               not know it was reading an answer to "Which languages do you
               speak?" could not say so (PM 2026-12-08). */
            content:
              `The question was: "${String(body.prompt ?? "What are you looking for from Ally?").slice(0, 160)}" `
              + `(key: ${String(body.questionKey ?? "looking_for").slice(0, 40)})\n\n`
              + `The person typed this as their own answer to add:\n"""${text}"""`,
          },
        ],
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) return Response.json(ALLOW);
    const data = await res.json();
    const raw = JSON.parse(data?.choices?.[0]?.message?.content ?? "{}") as {
      settling_need?: boolean;
      why_not?: string;
    };
    /* Only an explicit false refuses. A missing or malformed field is an
       outage, not a judgement (see "relevance fails open" above). */
    if (raw.settling_need === false) {
      return Response.json({
        ok: false,
        reason: "off_topic",
        message:
          typeof raw.why_not === "string" && raw.why_not.trim()
            ? raw.why_not.replace(/[<>`*_]/g, "").trim().slice(0, 160)
            : "That isn't something Ally can help you settle in with.",
      });
    }
    return Response.json(ALLOW);
  } catch {
    return Response.json(ALLOW);
  }
}
