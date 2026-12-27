/* PM 2026-12-21, from two onboarding runs side by side: one was asked
   "Have you found a long term place to stay in Bomdila yet?" and the other
   went straight past it to "What areas in Sanguem are you planning to stay
   at?".

   THE DEFECT. The AI review can remove a question two ways, and only one
   was guarded:

     DOOR 1  it names the key in skip_questions  -> validSkips refuses
             every mandatory key. Guarded.
     DOOR 2  it ANSWERS the question in its JSON -> the answer is stored,
             the flow's "an answer already given is not a question" walk
             steps over it, and notedLines had no line for has_place, so
             nothing on screen said it had happened.

   has_place gates home_area, anchor_goes_out, anchor_nearer, anchor_address
   and the Home housing panel, so the whole housing half of Ally could
   disappear with no trace.

   THE FIX, in two halves: a mandatory question the review answered is put
   to the person anyway, with the pinned value preselected (pinnedMandatory
   + the must-ask list in the flow); and every field the review may fill is
   read back in the notices. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notedLines, sanitizeExtracted, validSkips } from "../../src/frontend/lib/clarify.ts";
import { QUESTIONS, chipsOf, pinnedMandatory, type Answers } from "../../src/frontend/lib/onboarding.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..",
  "src/frontend/app/onboarding/OnboardingFlow.tsx"), "utf8");

/** The six chip answers the review is allowed to fill. */
const FILLABLE = ["is_new", "has_place", "stay_length", "anchor_nearer",
  "open_to_meet", "checkin_ok", "helper_role"] as const;

describe("door 1: the skip list still refuses a mandatory question", () => {
  test("validSkips drops it and keeps the optional one", () => {
    const upcoming = [
      { key: "has_place", prompt: "Have you found a long term place to stay yet?", mandatory: true },
      { key: "passion", prompt: "What are you passionate about?", mandatory: false },
    ];
    assert.deepEqual(validSkips(["has_place", "passion"], upcoming), ["passion"]);
  });
});

describe("door 2: answering a mandatory question does not remove it", () => {
  test("a mandatory key the review filled is named for asking", () => {
    const before = { city: "Sanguem", about_you: "I moved here for my partner's work." } as Answers;
    assert.deepEqual(pinnedMandatory({ has_place: "Not yet", passion: "dancing" }, before), ["has_place"]);
  });

  test("an OPTIONAL key the review filled is not - the flow stays short", () => {
    assert.deepEqual(pinnedMandatory({ passion: "dancing", stay_length: "Long term" }, {} as Answers), []);
  });

  test("a value the PERSON typed is never named - it is their own answer", () => {
    const typed = { has_place: "Yes" } as Answers;
    assert.deepEqual(pinnedMandatory({ has_place: "Not yet" }, typed), []);
  });

  test("an empty or blank fill is not an answer", () => {
    assert.deepEqual(pinnedMandatory({ has_place: "   " }, {} as Answers), []);
  });

  test("the flow asks it: 'settled' is answered AND seen, and it gates every walk", () => {
    assert.match(PAGE, /const settled = \(x: Question\) => answered\(x\) && !nextMustAsk\.includes\(x\.key\);/);
    assert.match(PAGE, /if \(nextApplicable\.every\(settled\)\) \{ toReview\(\); return; \}/,
      "the review screen is not reached over an unseen mandatory question");
    assert.match(PAGE, /let next = here === -1 \? nextApplicable\.findIndex\(\(x\) => !settled\(x\)\) : here \+ 1;/);
    assert.match(PAGE, /&& settled\(nextApplicable\[next\]!\) && !listQuestion/, "the step-over walk honours it");
    assert.ok(!/\|\| nextSkipped\[x\.key\];\s*\n\s*if \(nextApplicable\.every\(answered\)\)/.test(PAGE),
      "no walk still steps over an unseen mandatory question");
  });

  test("the key leaves the list the moment the person answers it", () => {
    assert.match(PAGE, /function carryMustAsk\(pinned: string\[\], answeredKey: string\): string\[\] \{/);
    assert.match(PAGE, /\.filter\(\(k\) => k !== answeredKey\)/);
  });

  test("the pinned value is kept, so the question is one tap", () => {
    /* pinnedMandatory names the key; it never deletes the answer, which is
       what preselects the chip through storedAsOption. */
    const extracted = { has_place: "Not yet" };
    pinnedMandatory(extracted, {} as Answers);
    assert.equal(extracted.has_place, "Not yet");
    /* PM 2026-12-27: storedAsOption now also takes the answers, so a
       neutral value the review pinned can be shown as the chip THIS
       screen offers - without it the pin arrived as an off-list extra
       chip that vanished on the first tap. */
    assert.match(PAGE, /storedAsOption\(q\.key, answers\[q\.key\] \?\? "", answers\)/);
  });
});

describe("nothing is pinned invisibly", () => {
  for (const key of FILLABLE) {
    test(`${key} is read back to the person`, () => {
      const chip = chipsOf(key)[0]!;
      const filled = sanitizeExtracted({ [key]: chip, verdict: "ok" }, {} as Answers, "x");
      /* The VALUE may be rewritten on the way in - open_to_meet's gender
         preference is neutralised by design (constitution 3). What matters
         here is that the field gets filled at all, because a filled field
         is what removes a question. */
      const stored = (filled as Record<string, string>)[key];
      assert.ok(typeof stored === "string" && stored.length > 0, "the review may fill it");
      const lines = notedLines(filled);
      assert.ok(lines.length > 0, `${key} must produce a notice`);
    });
  }

  test("a gender preference is still never inferred, notice or not", () => {
    /* The notice reads back what was STORED, so this cannot become a way
       to tell somebody Ally read a preference it refused to keep. */
    const filled = sanitizeExtracted({ open_to_meet: "Yes, preferably women", verdict: "ok" }, {} as Answers, "x");
    assert.equal((filled as Record<string, string>).open_to_meet, "Yes, open to both");
    assert.ok(!notedLines(filled).some((l) => /women|men\b/i.test(l)), notedLines(filled).join(" | "));
  });

  test("the two mandatory ones say what was read, in the person's words", () => {
    const l = notedLines({ has_place: "Not yet", is_new: chipsOf("is_new")[0] } as Answers);
    assert.ok(l.some((x) => /long term place to stay/i.test(x)), l.join(" | "));
    assert.ok(l.some((x) => /new to the city/i.test(x)), l.join(" | "));
  });

  test("the list is the one the sanitizer actually fills - a new key cannot slip in silently", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..",
      "src/frontend/lib/clarify.ts"), "utf8");
    const block = src.slice(src.indexOf("const CHOICE_KEYS = ["));
    const keys = (block.slice(0, block.indexOf("] as const")).match(/"([a-z_]+)"/g) ?? [])
      .map((q) => q.replace(/"/g, ""));
    assert.deepEqual(keys.sort(), [...FILLABLE].sort(),
      "if this fails, a field was added to CHOICE_KEYS without a notice line");
  });
});

describe("the question itself is unchanged", () => {
  test("has_place is still mandatory and still names the city", () => {
    const q = QUESTIONS.find((x) => x.key === "has_place")!;
    assert.equal(q.mandatory, true);
    assert.equal(q.promptFor?.({ city: "Bomdila" } as Answers),
      "Have you found a long term place to stay in Bomdila yet?");
    assert.deepEqual(q.options, ["Yes", "Not yet", "Staying somewhere temporary"]);
  });
});

test("the Mandatory pill renders on every question, not only catalogue-flagged ones (PM 2026-12-24)", () => {
  const PAGE = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "OnboardingFlow.tsx"),
    "utf8",
  );
  const stripped = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/\{q\.mandatory && <span className="pill pill-accent">Mandatory<\/span>\}/.test(stripped),
    "the pill is no longer gated on q.mandatory");
  assert.match(stripped, /<span className="pill pill-accent">Mandatory<\/span>/,
    "the Mandatory pill renders unconditionally on the question card");
});
