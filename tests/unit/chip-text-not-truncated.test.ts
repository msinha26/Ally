/* PM report 2026-12-27: a chip on "What are you looking for from Ally?"
   read "Connect me with relevant people who can" and stopped there.

   It was NOT a CSS clip - .chip sets no nowrap, no overflow:hidden and no
   text-overflow, so chips wrap. The STORED VALUE was already cut:

     she wrote  "...connect me with relevant people who can help me in my career."
     stored     "Connect me with relevant people who can "   <- 40 chars exactly

   clarify.ts's pickOpen caps a custom value with clean(raw, cap), and
   looking_for used the DEFAULT cap of 40 while its siblings use 60
   (absolute_nos) and 80 (meeting_people). The longest canonical chip on
   that very question is 35 characters, so the cap left five characters of
   headroom for a person's own words.

   Two faults, and the second is the one that mangles text at ANY cap:
   clean() sliced at a fixed index, so it cut mid-word and could leave a
   dangling preposition - and because it trimmed BEFORE slicing, the cut
   kept a trailing space.

   Run: node --test --experimental-strip-types tests/unit/chip-text-not-truncated.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOOKING_FOR_THEMES } from "../../src/frontend/lib/onboarding.ts";
import { lookingForProseForTests } from "../../src/frontend/lib/profileText.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const CLARIFY = readFileSync(join(ROOT, "src/frontend/lib/clarify.ts"), "utf8");
const CSS = readFileSync(join(ROOT, "src/frontend/app/globals.css"), "utf8");

describe("a chip shows the whole of what the person said", () => {
  test("looking_for's cap leaves room for a real sentence, not five characters", () => {
    const longest = Math.max(...LOOKING_FOR_THEMES.map((t) => t.length));
    const call = /pickOpen\("looking_for",\s*LOOKING_FOR_THEMES(?:,\s*(\d+))?\)/.exec(CLARIFY);
    assert.ok(call, "the looking_for pickOpen call must be findable");
    const cap = call![1] ? Number(call![1]) : 40;
    assert.ok(cap >= longest * 2,
      `cap ${cap} is too tight: the longest chip on this very question is ${longest}`);
  });

  test("clean() cuts on a word boundary, never mid-word", () => {
    /* The reported value died on "who can" - a dangling preposition is
       worse than a shorter, whole phrase. */
    const body = CLARIFY.slice(CLARIFY.indexOf("const clean = "));
    const fn = body.slice(0, body.indexOf("\n  };") + 5);
    assert.doesNotMatch(fn, /\.trim\(\)\.slice\(0, cap\)/,
      "trim-then-slice leaves the cut's trailing space on the stored value");
    assert.match(fn, /lastIndexOf\(" "\)/,
      "a cut must fall back to the last whole word");
  });

  test("the cut value is trimmed AFTER cutting, so no trailing space is stored", () => {
    const body = CLARIFY.slice(CLARIFY.indexOf("const clean = "));
    const fn = body.slice(0, body.indexOf("\n  };") + 5);
    assert.match(fn, /slice\([^)]*\)[\s\S]{0,40}\)\.trim\(\)/,
      "trim must come after the slice, or the cut's trailing space is stored");
  });

  test("and the chip itself never clips - it wraps", () => {
    const chip = CSS.slice(CSS.indexOf("\n.chip {"), CSS.indexOf("\n.chip-on"));
    assert.doesNotMatch(chip, /white-space:\s*nowrap/);
    assert.doesNotMatch(chip, /text-overflow/);
    assert.doesNotMatch(chip, /overflow:\s*hidden/);
  });
});

/* PM report 2026-12-27: the summary read

     "Right now, I'm looking for connect me with relevant people who can
      and the essentials nearby."

   LOOK_FOR_PROSE turns each canonical chip into a NOUN PHRASE that reads
   after "looking for" ("Show me the essentials nearby" -> "the essentials
   nearby"). A value the person typed themselves has no entry, and the
   fallback lowercased the raw chip - so an IMPERATIVE SENTENCE was spliced
   into a noun-phrase slot. The code comment there already anticipated this
   for older canonical wordings; custom values were never covered, even
   though pickOpen deliberately keeps them. */
describe("a typed looking-for value reads as English in the summary", () => {
  test("the imperative lead-in is dropped, so it reads after 'looking for'", () => {
    assert.equal(
      lookingForProseForTests("Connect me with relevant people who can help me in my career"),
      "relevant people who can help me in my career");
  });

  test("every imperative shape the chips use is handled", () => {
    for (const [raw, want] of [
      ["Show me good theatre groups", "good theatre groups"],
      ["Point me to rehearsal spaces", "rehearsal spaces"],
      ["Tell me about open auditions", "open auditions"],
      ["Help me find an acting coach", "an acting coach"],
      ["Answer my questions about agents", "questions about agents"],
    ] as const) {
      assert.equal(lookingForProseForTests(raw), want, raw);
    }
  });

  test("a value that is already a noun phrase is left alone", () => {
    assert.equal(lookingForProseForTests("cheap rehearsal space"), "cheap rehearsal space");
  });

  test("the canonical chips still use their own prose", () => {
    assert.equal(lookingForProseForTests("Show me the essentials nearby"), "the essentials nearby");
    assert.equal(lookingForProseForTests("Connect me with locals who can help"), "locals who can help");
  });
});
