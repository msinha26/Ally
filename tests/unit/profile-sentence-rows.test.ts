/* The profile's sentence rows (PM rule 2026-12-09, verbatim: "Every
   sentence in the profile must start in a new row").

   Pinned here so none of it can drift:
   1. The deterministic composition ("How Ally sees you") puts every
      sentence on its own row: a row never carries two sentences.
   2. The model path obeys the same rule whatever it writes: the
      sanitizer reflows a run-on paragraph into rows, so the rule holds
      even when the model ignores it.
   3. The prompt is versioned for the rule (profile-writer.v3.md; v2
      stays beside it, unedited) and the route's schema asks for the
      same layout.
   4. The public summary is untouched: it stays one flowing paragraph,
      its own standing rule. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildParagraphs } from "../../src/frontend/lib/profileText.ts";
import { rulesSummaries, sanitizeSummaries } from "../../src/frontend/lib/summarize.ts";
import { PROFILE_WRITER_PROMPT, PROMPT_PARTS, composeSystemPrompt } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "../../src/frontend/lib/prompts");

const ANSWERS: Record<string, string> = {
  name: "abc",
  is_new: "Yes, I'm new here",
  city: "Chennai",
  moved_from: "Imphal, Manipur",
  moved_reason: "for your spouse's job",
  stay_length: "Long term",
  about_you: "I am a homemaker. I love cooking.",
  languages: "Hindi | English | Punjabi | Bengali",
  marital_status: "Married",
};

/** One row must be one sentence: it ends as a sentence and no sentence
    boundary followed by a capital lives inside it. */
function rowsAreSentences(summary: string): void {
  for (const row of summary.split("\n")) {
    if (!row.trim()) continue; /* the blank line between themes */
    assert.ok(/[.!?]$/.test(row), `a row does not end as a sentence: "${row}"`);
    assert.doesNotMatch(row, /(?<=[.!?])\s+[A-Z]/, `two sentences share one row: "${row}"`);
  }
}

describe("the deterministic composition: every sentence starts in a new row", () => {
  test("the private summary is rows of single sentences", () => {
    const summary = buildParagraphs(ANSWERS).join("\n\n");
    rowsAreSentences(summary);
    const r = rulesSummaries(ANSWERS);
    rowsAreSentences(r.summaryPrivate);
    /* A row never starts mid-sentence: the first row names her. */
    assert.match(r.summaryPrivate.split("\n")[0], /^You are abc\.$/);
  });

  test("the public summary stays one flowing paragraph", () => {
    const r = rulesSummaries(ANSWERS);
    assert.ok(!r.summaryPublic.includes("\n"), "the public summary is not one paragraph any more");
  });
});

describe("the model path obeys the row whatever it writes", () => {
  test("a run-on model paragraph comes back one sentence per row", () => {
    const out = sanitizeSummaries(
      {
        summary_private: "You are abc. You're moving here from Imphal, Manipur. You haven't arrived yet. Your stay here is long term.",
        summary_public: "I'm abc, a homemaker, moving soon.",
        distress: false,
      },
      ANSWERS,
    );
    assert.ok(out);
    assert.equal(
      out!.summaryPrivate,
      "You are abc.\nYou're moving here from Imphal, Manipur.\nYou haven't arrived yet.\nYour stay here is long term.",
    );
    rowsAreSentences(out!.summaryPrivate);
  });
});

describe("the prompt is versioned for the rule (profile-writer.v7.md)", () => {
  /* MOVED TO v5 on 2026-12-15: the row rule this file defends is unchanged
     and still has to be carried by whichever version is live, so the pin
     follows the live pointer. v5 supersedes v4 for the guided-starter rule
     (numbered Tell Me About Yourself lines must never be echoed); v4 stays
     on disk, unedited, as v3 and v2 do. */
  test("the live prompt carries the rule, and the one before it stays unedited", () => {
    assert.equal(PROFILE_WRITER_PROMPT, "profile-writer.v7.md");
    const v3 = readFileSync(join(ROOT, PROFILE_WRITER_PROMPT), "utf8");
    for (const part of PROMPT_PARTS) {
      assert.ok(v3.includes(`## ${part}`), `missing PRD 12.3 part: ${part}`);
    }
    assert.match(v3, /Every sentence in the profile must\s+start in a new row/, "the PM rule is not quoted in the version note");
    const composed = composeSystemPrompt(PROFILE_WRITER_PROMPT, [ROOT]);
    assert.match(composed, /every\s+sentence\s+starts\s+on\s+its\s+own\s+row/i, "the composed prompt does not carry the row rule");
    assert.match(composed, /single\s+\\n\s+after\s+each\s+sentence/, "the row layout is not spelled out");
    /* v4 stays, unedited (PRD 12.8): the row rule is still its text, and it
       must not carry v5's guided-format rule. */
    const v4 = readFileSync(join(ROOT, "profile-writer.v4.md"), "utf8");
    assert.ok(v4.length > 0);
    assert.doesNotMatch(v4, /GUIDED FORMAT/, "v4 was edited in place");
    const v2 = readFileSync(join(ROOT, "profile-writer.v2.md"), "utf8");
    assert.ok(v2.length > 0);
    assert.doesNotMatch(v2, /must start in a new row/, "v2 was edited in place");
  });

  test("the route's schema asks the model for the same layout", () => {
    const route = readFileSync(join(import.meta.dirname, "../../src/frontend/app/api/summarize/route.ts"), "utf8");
    assert.match(route, /every sentence on its own line/, "the schema still asks for run-on paragraphs");
  });
});

describe("PM 2026-12-24: the profile header reads YOUR ALLY PROFILE / area+state / Newcomer-or-Helper", () => {
  const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
  const PAGE = readFileSync(join(FE, "app", "(app)", "profile", "page.tsx"), "utf8");
  const head = PAGE.slice(PAGE.indexOf("page-head"));

  test("the heading 'Your Ally Profile' sits above the name in the shared label style", () => {
    assert.match(PAGE, /<span className="label"[^>]*>YOUR ALLY PROFILE<\/span>/, "the heading text itself is ALL CAPS (PM 2026-12-24)");
    assert.ok(PAGE.indexOf("YOUR ALLY PROFILE") < PAGE.indexOf("{m.displayName}"), "label is above the name");
  });

  test("left of the lanterns: the area with its state code (Koramangla, KN)", () => {
    assert.match(PAGE, /stateCode\(cityById\(me\.cityId \?\? ""\)\?\.state \?\? null\)/);
    assert.match(PAGE, /, \$\{code\}/);
    assert.ok(head.indexOf("m.basics.areaName") > -1 && head.indexOf("m.basics.areaName") < head.indexOf("<LanternIcon"), "area+code is left of the lanterns");
  });

  test("right of the lanterns: Newcomer or Helper from the onboarding answer", () => {
    assert.match(PAGE, /me\.memberKind === "newcomer" \? "Newcomer" : "Helper"/);
    assert.ok(head.indexOf('"Newcomer"') > head.indexOf("m.lanterns"), "the pill is right of the lanterns");
  });

  test("the state codes cover the registry's states (KN for Karnataka)", () => {
    const cities = readFileSync(join(FE, "lib", "cities.ts"), "utf8");
    assert.match(cities, /"Karnataka": "KN"/);
    assert.match(cities, /export const stateCode/);
  });
});
