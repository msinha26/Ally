/* PM rule 2026-12-09, verbatim: "WHAT AREAS ARE YOU PLANNING TO SAY AT
   SHOULD BE A MULTISELECT OPTION ALLOWING USER TO SELECT MAX 5 AREAS"
   (screenshot: the "What areas are you planning to stay at?" question
   as a single-answer dropdown, "Select an area in Chennai").

   The question is a MULTIselect of the city's live areas now, five
   picks at most. The single-pick dropdown of 2026-12-04 ("Show list
   of areas in a dropdown for user to select.") keeps its other halves:
   the list is still the SELECTED city's runtime areas, never chips,
   and "Not sure yet" is still a real answer. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const ONB = F("app", "onboarding", "page.tsx");
const QUE = F("lib", "onboarding.ts");
const ROUTE = F("app", "api", "onboarding", "complete", "route.ts");
const stripped = ONB.replace(/\/\*[\s\S]*?\*\//g, "");

describe("home_area is a multiselect of up to 5 areas (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted at every changed site", () => {
    assert.ok((ONB.match(/MULTISELECT OPTION ALLOWING/g) ?? []).length >= 2,
      "quoted at the multiselect control and at Add");
    assert.ok(QUE.includes("MULTISELECT OPTION ALLOWING"),
      "quoted beside the question definition");
    assert.ok(ROUTE.includes("MULTISELECT OPTION ALLOWING"),
      "quoted at the complete route's typed-area registration");
    assert.ok(!stripped.includes("MULTISELECT OPTION ALLOWING"),
      "the quote lives in comments, and comments never render");
  });

  test("the control is a multiple select of the city's areas, not a single-answer dropdown", () => {
    assert.match(ONB, /<select[\s\S]{0,200}?multiple/);
    assert.match(ONB, /value=\{multiNow\.filter\(Boolean\)\}/,
      "the control holds every picked area, not multiNow[0]");
    assert.ok(!/value=\{multiNow\[0\] \?\? ""\}/.test(stripped),
      "the single-answer value is gone");
    assert.match(ONB, /aria-label=\{`Select up to 5 areas in \$\{answers\.city \?\? "your city"\}`\}/);
    assert.match(ONB, /\(runtimeAreas \?\? \[\]\)\.map\(\(o\) =>/,
      "the options are still the selected city's runtime areas");
  });

  test("the pick is capped at 5, and the cap is visible, never silent", () => {
    assert.match(ONB, /next\.length > 5\) \{\s*\n\s*next = next\.slice\(0, 5\);/,
      "a sixth pick is trimmed to five");
    assert.match(ONB, /setAreaCapNotice\("You can pick up to 5 areas - the rest were left unpicked\."\)/,
      "and the person is told");
    assert.match(ONB, /Pick up to 5 areas - \$\{multiNow\.filter\(\(v\) => v !== "Not sure yet"\)\.length\} picked\./,
      "the counter names the cap and the count");
  });

  test("Not sure yet is still a real answer, and never rides alongside a real area", () => {
    assert.match(ONB, /<option value="Not sure yet">Not sure yet<\/option>/);
    assert.match(ONB, /if \(next\.includes\("Not sure yet"\)\) \{[\s\S]{0,200}?next = reals\.length > 0 \? reals : \["Not sure yet"\];/,
      "picking a real area beside it keeps the real areas; alone, it stands");
  });

  test("Add appends on the multiselect, capped at five", () => {
    /* CHANGED 2026-12-14: Add takes a LIST now - "Tenning, Athibung" is
       two areas, one per row (PM bug 2), so the spread is ...typed
       rather than a single v. What this pins is unchanged: Add appends
       to what is already picked, drops "Not sure yet", and caps at
       five. */
    assert.match(ONB, /\[\.\.\.new Set\(\[\.\.\.m\.filter\(\(x\) => x !== "Not sure yet"\), \.\.\.typed\]\)\]\.slice\(0, 5\),/);
  });

  test("the answer stores every picked area, the store pins from the first", () => {
    /* The store's own rule (store.ts, unchanged): "The first of several
       planned areas" becomes the home pin; the whole list is kept in
       the onboarding answers. */
    assert.match(F("lib", "store.ts"), /answers\.home_area\.split\(" \| "\)\[0\]/);
  });

  test("every unknown TYPED area registers, not only the first", () => {
    /* The multiselect can hold several typed names on the error path
       (the list didn't load). The first placed one wins the pin, the
       same rule the single-name loop had; the rest still register so
       they exist as areas at all. */
    assert.match(ROUTE, /const typedAreas = \(answers\.home_area \?\? ""\)/);
    assert.match(ROUTE, /for \(const typedArea of typedAreas\) \{/);
    const apply = ROUTE.indexOf("applyOnboardingAnswers(");
    const loop = ROUTE.indexOf("for (const typedArea of typedAreas)");
    assert.ok(apply > -1 && loop > apply, "registration still comes after the answers are applied");
  });
});
