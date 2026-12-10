/* PM rule 2026-12-10, verbatim: "whatever the user is speaking should be
   typed as is in the tell me about yourself text box. Every sentence must
   start with a new row. ... If the user adds or speaks anything new using
   the mic again, those texts will be added below." and, for the profile
   screen: "the profile data information, where every sentence will start
   with a new row, and a summary section where again every sentence will
   start with a new row."

   Row breaks for SPEECH are one row per mic press (PM decision
   2026-12-10): a speech-to-text transcript usually arrives with no
   punctuation at all, so there is nothing to split a burst on, and
   inventing sentence breaks would stop the text being "as is". Each time
   the person stops speaking, that burst lands on its own row, below what
   is already there. The PROFILE text is model-written prose and does have
   punctuation, so there each sentence gets its own row. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sentenceRows } from "../../src/frontend/lib/profileText.ts";

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FRONTEND, p), "utf8");

describe("the profile and the summary put every sentence on its own row", () => {
  test("sentences are split onto their own rows", () => {
    assert.equal(
      sentenceRows("You moved here for work. You're staying in Koramangala. You speak Hindi."),
      "You moved here for work.\nYou're staying in Koramangala.\nYou speak Hindi.");
  });

  test("question and exclamation marks end a row too", () => {
    assert.equal(
      sentenceRows("You like quiet cafes. Who wouldn't? That's the plan!"),
      "You like quiet cafes.\nWho wouldn't?\nThat's the plan!");
  });

  test("a decimal, an abbreviation and an initial never split a sentence", () => {
    assert.equal(sentenceRows("Your budget is Rs. 2.5 lakh a month."),
      "Your budget is Rs. 2.5 lakh a month.");
    assert.equal(sentenceRows("You work at Excellogics Tech Solutions Pvt. Ltd. in Kohima."),
      "You work at Excellogics Tech Solutions Pvt. Ltd. in Kohima.");
  });

  test("paragraph breaks survive, and the split is idempotent", () => {
    const two = "You moved for work. You like books.\n\nYou're open to meeting people.";
    const once = sentenceRows(two);
    assert.ok(once.includes("\n\n"), "a blank line between paragraphs is kept");
    assert.equal(sentenceRows(once), once, "running it twice changes nothing");
  });

  test("empty and whitespace input stay harmless", () => {
    assert.equal(sentenceRows(""), "");
    assert.equal(sentenceRows("   "), "");
  });

  test("the review screen puts BOTH the profile and the summary through it", () => {
    const form = read("app/onboarding/review/ReviewForm.tsx");
    assert.ok(form.includes("sentenceRows"),
      "the profile screen must lay its text out one sentence per row");
    const uses = (form.match(/sentenceRows\(/g) ?? []).length;
    assert.ok(uses >= 2,
      `both the profile text and the summary go through it, found ${uses} use(s)`);
  });
});

describe("the mic adds each burst on its own row, below what is there", () => {
  const page = read("app/onboarding/page.tsx");

  test("a new transcript is joined with a NEWLINE, never a space", () => {
    assert.ok(/\$\{d\.trim\(\)\}\\n\$\{text\}/.test(page),
      "a second burst must land below the first, not run on after it");
    assert.ok(!/`\$\{d\.trim\(\)\} \$\{text\}`/.test(page),
      "the old space join ran two separate bursts into one row");
  });

  test("the first burst starts the box with no leading blank row", () => {
    assert.ok(/d\.trim\(\) \? `\$\{d\.trim\(\)\}\\n\$\{text\}` : text/.test(page),
      "an empty box takes the transcript as it is");
  });
});
