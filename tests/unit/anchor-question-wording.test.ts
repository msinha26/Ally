/* PM report 2026-12-10, verbatim: "You don't need to write the full address
   because it looks very clumsy. You just have to write the company or the
   office name and slash and dash the pin code in the question so that it
   looks cleaner."

   The screen had pasted the whole anchor_address answer into the question.
   The answer itself is untouched - it stays the person's own words, and the
   areas work still measures from the full address; this only chooses which
   part of it the QUESTION says back. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { anchorShortName, questionByKey } from "../../src/frontend/lib/onboarding.ts";

const REPORTED = "Excellogics Tech Solutions Pvt Ltd\n"
  + "STPI Kohima Centre, Directorate of IT& C Building, Thizama, Road, Kohima, Nagaland 797001";

describe("the anchor question names the place, not the whole address", () => {
  test("the reported address becomes name and PIN", () => {
    assert.equal(anchorShortName(REPORTED), "Excellogics Tech Solutions Pvt Ltd - 797001");
  });

  test("a one-line address splits at the first comma", () => {
    assert.equal(
      anchorShortName("Infosys Ltd, Electronics City Phase 1, Bengaluru, Karnataka 560100"),
      "Infosys Ltd - 560100");
  });

  test("a name with no PIN, and a PIN with no name, each stand alone", () => {
    assert.equal(anchorShortName("St Joseph's College"), "St Joseph's College");
    assert.equal(anchorShortName("797001"), "797001");
  });

  test("an empty answer names nothing, so the generic wording stands", () => {
    assert.equal(anchorShortName(""), "");
    assert.equal(anchorShortName("   \n  "), "");
  });

  test("a very long name is cut rather than filling the screen", () => {
    const long = anchorShortName(`${"A".repeat(90)}, Kohima 797001`);
    assert.ok(long.length <= 70, `still too long: ${long.length}`);
    assert.ok(long.includes("797001"), "the PIN survives the cut");
  });

  test("the question itself is short now, and keeps the 10 km ask", () => {
    const q = questionByKey("anchor_nearer")!;
    const asked = q.promptFor!({ anchor_address: REPORTED } as never);
    assert.ok(asked.includes("Excellogics Tech Solutions Pvt Ltd - 797001"));
    assert.ok(!asked.includes("Directorate"), "no street line in the question");
    assert.ok(!asked.includes("near the Excellogics"), '"the" before a company name reads wrong');
    assert.ok(asked.includes("10 km"), "the commute ask is still there");
  });

  test("with no address the question falls back to its own wording", () => {
    const q = questionByKey("anchor_nearer")!;
    assert.equal(q.promptFor!({} as never),
      "Would you prefer staying near your office or college? If yes, would a max distance of 10 km be fine to commute?");
  });
});
