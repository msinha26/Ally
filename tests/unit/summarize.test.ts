/* The sanitizer that judges the profile-writer's proposals (the "rules
 * decide" half): every rule the PM set, as a refusal, never a repair.
 *
 * Run: node --test tests/unit/summarize.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  rulesSummaries, sanitizeSummaries,
} from "../../src/frontend/lib/summarize.ts";
import { buildParagraphs, buildPublic } from "../../src/frontend/lib/profileText.ts";

/* The live complaint's answer set shape: a real newcomer. */
const ANSWERS: Record<string, string> = {
  name: "Aarav",
  /* The city he is settling into, stated. Bengaluru used to be allowed
     in a summary unconditionally, as "the app's own city"; since
     2026-12-14 ("ALL DEFAULT TO Bengaluru MUST BE REMOVED") a summary
     may only name THIS person's cities, so the fixture says which his
     is - exactly as onboarding would. */
  city: "Bengaluru",
  is_new: "Yes, I'm new here",
  moved_from: "Lucknow, Uttar Pradesh",
  moved_reason: "I moved for a job",
  profession: "product manager",
  weekends: "napping and games",
  passion: "talk to people",
  looking_for: "A quiet café | Meeting people",
  food_veg: "Veg only",
  food_drink: "Filter coffee, no sugar",
  absolute_nos: "crowded malls",
  home_area: "Koramangala",
};

function good(raw: Record<string, unknown>) {
  return sanitizeSummaries(raw, ANSWERS);
}

const PASSING = {
  summary_private: "You are Aarav.\n\nYou're here for a job, and work-wise you're a product manager. Your weekends are napping and games.\n\nRight now, you're looking for a quiet café and company.",
  summary_public: "I'm Aarav, new to Bengaluru, a product manager. I'm looking for a quiet café and company.",
  distress: false,
};

describe("sanitizeSummaries: the model proposes, the rules decide", () => {
  test("a clean reply passes, marked as the model's", () => {
    const ok = good(PASSING);
    assert.ok(ok);
    assert.equal(ok!.source, "mistral");
  });

  test("a numbered starter line or an ellipsis is refused, both texts", () => {
    /* The 2026-12-15 report: with the key set, the model echoed the guided
       blob's raw form into the private summary. The prompt forbids it;
       this refusal is the hard half - anything off-spec falls back to the
       deterministic composition. */
    assert.equal(good({
      ...PASSING,
      summary_private: PASSING.summary_private + "\n1. I moved or will move to Pune because ...my husband got a job here.",
    }), null);
    assert.equal(good({
      ...PASSING,
      summary_public: PASSING.summary_public + " ...and more.",
    }), null);
    assert.equal(good({
      ...PASSING,
      summary_private: PASSING.summary_private + "\n2) Coming with me are my husband, our dog.",
    }), null);
  });

  test("the deterministic composition is the no-key default and the fallback shape", () => {
    const r = rulesSummaries(ANSWERS);
    assert.equal(r.source, "rules");
    assert.equal(r.summaryPrivate, buildParagraphs(ANSWERS).join("\n\n"));
    assert.equal(r.summaryPublic, buildPublic(ANSWERS));
  });

  test("a summary may name the app's city or the moved-from city, never a third one", () => {
    const invented = good({ ...PASSING, summary_public: PASSING.summary_public + " I miss Delhi." });
    assert.equal(invented, null);
    /* The moved-from city is the person's own word. */
    assert.ok(good({ ...PASSING, summary_private: PASSING.summary_private + " You moved from Lucknow, Uttar Pradesh." }));
  });

  test("foul or sexual language is refused, both texts", () => {
    assert.equal(good({ ...PASSING, summary_public: "Looking for a hook up." }), null);
    assert.equal(good({ ...PASSING, summary_private: PASSING.summary_private + " You are a bastard." }), null);
  });

  test("a gendered pronoun is refused when the answers never stated gender", () => {
    assert.equal(good({ ...PASSING, summary_private: "You are Aarav. She works as a product manager." }), null);
    /* Stated gender unblocks it. */
    const stated = sanitizeSummaries(
      { ...PASSING, summary_private: "You asked Ally to address you as a woman." },
      { ...ANSWERS, gender: "Woman" }
    );
    assert.ok(stated);
  });

  test("private fields never reach the public text", () => {
    for (const leak of [
      "I'm 25_34", "I'm married", "originally from Lucknow",
      "check in with me on WhatsApp only", "I'd spend about 500",
      "never suggest crowded malls", "reach me at me@mail.com",
    ]) {
      assert.equal(good({ ...PASSING, summary_public: PASSING.summary_public + " " + leak }), null, leak);
    }
  });

  test("label-and-fragment lines are refused, in either text", () => {
    assert.equal(good({ ...PASSING, summary_private: "Your weekends: napping games" }), null);
    assert.equal(good({ ...PASSING, summary_public: "Profession: product manager" }), null);
  });

  test("markdown, emojis and length caps are refused", () => {
    assert.equal(good({ ...PASSING, summary_private: "## About you" }), null);
    assert.equal(good({ ...PASSING, summary_public: PASSING.summary_public + " 😀" }), null);
    assert.equal(good({ ...PASSING, summary_public: PASSING.summary_public.padEnd(301, "x") }), null);
  });

  test("anything off-spec in shape is refused: no partial credit, no repair", () => {
    assert.equal(good({ summary_private: "Only private here." }), null);
    assert.equal(good({ summary_public: "Only public here.", distress: false }), null);
    assert.equal(good("not an object"), null);
    assert.equal(good(null), null);
  });
});

/* PM rule 2026-12-04 ("Neither profile nor how others see captures all
   the food preferences. PLS FIX IT"): the model may reword the private
   summary, but it may not DROP a preference the person picked - any
   eating option missing from the model's text is said in Ally's own
   food line, appended. */
describe("sanitizeSummaries: no picked eating preference may be dropped", () => {
  const many: Record<string, string> = { ...ANSWERS, food_veg: "South Indian | North Indian | Thai | Continental" };
  const dropped = {
    summary_private: "You are Aarav.\n\nYou're here for a job, and work-wise you're a product manager. Your weekends are napping and games.",
    summary_public: "I'm Aarav, new to Bengaluru, a product manager. I'm looking for a quiet café and company.",
    distress: false,
  };

  test("a model summary that dropped options gets them appended in Ally's own food line", () => {
    const r = sanitizeSummaries(dropped, many);
    assert.ok(r, "the summary still passes");
    assert.ok(r!.summaryPrivate.includes("Food-wise, you're south indian, north indian, thai and continental."), r!.summaryPrivate);
  });

  test("a model summary that already says every option passes with every sentence on its own row", () => {
    const complete = {
      ...dropped,
      summary_private: "You are Aarav.\n\nFood-wise, you're south indian, north indian, thai and continental. Your weekends are napping and games.",
    };
    const r = sanitizeSummaries(complete, many);
    assert.ok(r);
    /* PM rule 2026-12-09, verbatim: "Every sentence in the profile must
       start in a new row". Nothing is appended when the model said it all,
       but the layout is the rule: one sentence per row. */
    assert.equal(
      r!.summaryPrivate,
      "You are Aarav.\nFood-wise, you're south indian, north indian, thai and continental.\nYour weekends are napping and games.",
      "nothing appended, every sentence on its own row",
    );
  });
});
