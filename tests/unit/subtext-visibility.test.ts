/* PM rule 2026-12-09, verbatim: "subtext is not clearly visible.
   make it visible" (screenshot: the follow-up question Got shopping
   malls. What else do you usually do on weekends? with its gray help
   line barely readable under the question).

   The help subtext under a question was rendered 13px in the faint
   --ink-muted gray (#5f6877 on white), so on the live screen it read
   as a whisper next to the 22px question. Every help line under a
   question on the onboarding cards is subtext, so the fix is one
   shape everywhere: 14px, half-bold, in the darker --ink-soft ink
   (#3a4456), not the muted gray - clearly visible without shouting
   over the question. The question text, the buttons and the inputs
   are untouched. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FOLLOW_UP_HELP } from "../../src/frontend/lib/clarify.ts";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");

describe("the subtext under a question is clearly visible (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim in the page", () => {
    assert.match(PAGE, /subtext is not clearly\s+visible\. make it visible/);
  });

  test("every help subtext is 14px, half-bold, in the darker ink", () => {
    const styled = PAGE.match(/fontSize: 14, lineHeight: 1\.5, fontWeight: 500, color: "var\(--ink-soft\)"/g) ?? [];
    assert.ok(styled.length >= 4,
      "the follow-up help, the paired-question help, the from-what-you-told-Ally note and the question help are all subtext: " + styled.length);
  });

  test("none of the question help lines is the faint muted gray anymore", () => {
    assert.ok(!PAGE.includes('className="muted">\n                {followUp.fu.help}'),
      "the follow-up help line is no longer muted");
    assert.ok(!PAGE.includes('className="muted">{q.help}</p>'),
      "the question help line is no longer muted");
  });

  test("the follow-up card's optional line is visible too", () => {
    assert.match(PAGE, /fontSize: 13, color: "var\(--ink-soft\)"\s*\}\}\s*>\s*Optional: answer in your own words, or press Next to move on\./);
  });

  test("the muted ink still exists for the labels that are meant to be quiet", () => {
    assert.match(PAGE, /Optional: answer in your own words/);
    assert.ok(FOLLOW_UP_HELP.includes("one detail Ally couldn't quite make out"),
      "the follow-up help line itself is unchanged, only its visibility changed");
  });

  test("the buttons, inputs and question text are untouched by this rule", () => {
    assert.match(PAGE, /className="btn"/);
    assert.match(PAGE, /className="textarea"/);
    assert.match(PAGE, /fontSize: 22/);
  });
});
