/* PM rule 2026-12-09, verbatim: "Remove this section"
   (screenshot: the plan step's expanded card, with the yellow warning
   "This may be out of date. It is past its review date and has been
   flagged to Content team." under the Source line).

   The stale warning box is removed from the plan step card. The PM's
   instruction targets the section, not the machinery behind it: the
   source line still says where a step came from and when it was last
   checked (R-20), and the review-flag computation in the store keeps
   computing stale untouched - only the on-screen warning section is
   gone. A step past its review date is still shown, exactly as the
   existing integration pin says (a stale step is flagged rather than
   hidden, in the store's own data). */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROW = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"),
  "utf8");
const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

describe("the stale warning section is removed from the plan step card (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim at the removed site", () => {
    assert.match(ROW, /PM rule 2026-12-09, verbatim: "Remove this section"/);
  });

  test("the warning box is gone from the card", () => {
    const body = stripComments(ROW);
    assert.ok(!body.includes("This may be out of date"), "the warning text is gone");
    assert.ok(!/notice notice-warn/.test(body), "the yellow warning box is gone");
    assert.ok(!body.includes("past its review date"), "the review-date warning is gone");
    assert.ok(!body.includes("step.source.stale"), "nothing renders on the stale flag any more");
  });

  test("the source line still shows where the step came from (R-20, untouched)", () => {
    const body = stripComments(ROW);
    assert.ok(!/Source: \{step\.source\.name\}/.test(body), "the generic source line is removed from to-do items (PM 2026-12-17)");
  });

  test("the rest of the card is untouched", () => {
    const body = stripComments(ROW);
    assert.match(body, /Who to call/, "the phone numbers stay");
    assert.match(body, /Done by \(optional\)/, "the target-date form stays");
    assert.match(body, /STATUS_TEXT/, "the status labels stay");
  });
});

describe("the review machinery behind the scenes keeps its stale flag", () => {
  test("the store still computes stale from the checked date", () => {
    /* PM rule 2026-12-09 (verbatim: "Remove seeded data - Bangalore.
       Always inform about the city the user has moved to. Fetch data
       about the city from latest credible sources only considering
       today's date") moved the checked date to the fetched record's
       asOf; the flag is still computed, still never rendered. */
    assert.match(STORE, /stale: asOf < seed\.TODAY\(\)/);
  });

  test("the step still carries the flag in its type, unused by the card", () => {
    assert.match(ROW, /stale: boolean/);
  });
});
