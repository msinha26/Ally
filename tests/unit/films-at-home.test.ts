/* PM 2026-12-20: "cinema can appear if people mentioned Netflix, Sony TV,
   television, youtube etc."
 
   `films` was in the closed tag list and mapped to `cinema`, but the prompt
   only ever illustrated art, meditation and green tea - so the model was
   left to decide for itself whether "I binge Netflix on weekends" was a
   films answer, and a cinema never reached the curation of someone whose
   whole relationship with film is at home.
 
   This is the MODEL's reading, so it is fixed in the prompt, not in code.
   PM 2026-12-04: no keyword rule may touch her sentences - a table in
   rules.ts matching "netflix" would be exactly that, and it is the one
   thing the clarifier exists to avoid. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
const PROMPT = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");
const RULES = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "rules.ts"), "utf8");
const CLARIFY = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");

describe("watching at home is a films answer", () => {
  test("the prompt says so, with the examples the PM gave", () => {
    for (const word of ["Netflix", "YouTube", "television"]) {
      assert.ok(new RegExp(word, "i").test(PROMPT),
        `the prompt must tell the model that "${word}" is a films answer`);
    }
  });

  test("it says watching at home counts, not only going out", () => {
    assert.match(PROMPT, /films[\s\S]{0,400}?at\s+home/i,
      "the tag must be described as covering watching at home");
  });

  test("the tag itself is unchanged and still closed", () => {
    assert.match(CLARIFY, /"films"/, "films stays in the closed set");
    assert.match(RULES, /films: \["cinema"\]/, "and still means a cinema");
  });
});

describe("the reading stays the model's", () => {
  test("no keyword table turns these words into an interest tag", () => {
    /* PM 2026-12-04: "NO DETERMINISTIC RULES SHOULD BE FOLLOWED IN
       ANALYSING CUSTOMER INPUT."

       Scoped to the interest-tag path on purpose. rules.ts DOES match
       "netflix" and "youtube" elsewhere - in NOT_COMPANY, which decides
       whether an ask for company actually needs company (PM 2026-12-17).
       That is a different question about a different input, and it stays. */
    const table = /export const INTEREST_CATEGORIES[\s\S]*?\n\};/.exec(RULES)?.[0] ?? "";
    assert.ok(table, "INTEREST_CATEGORIES must be findable");
    const tags = /const INTEREST_TAGS = \[[\s\S]*?\];/.exec(CLARIFY)?.[0] ?? "";
    assert.ok(tags, "INTEREST_TAGS must be findable");
    for (const word of ["netflix", "youtube", "sony", "television"]) {
      assert.ok(!new RegExp(word, "i").test(table),
        `the category table must not match "${word}" - that is the clarifier's job`);
      assert.ok(!new RegExp(word, "i").test(tags),
        `the closed tag set must not match "${word}" either`);
    }
    assert.ok(!/includes\(|test\(|indexOf\(/.test(table),
      "the table maps closed tags to categories; it never reads her sentences");
  });

  test("the live prompt is a numbered version", () => {
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier\.v\d+\.md$/);
  });
});
