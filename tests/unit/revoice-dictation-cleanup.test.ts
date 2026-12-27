/* PM report 2026-12-27, on a profile that read:

     "You think the..."
     "you're you're a you're an aspiring actor."
     "You are, you are moving here to learn, theater acting"

   WHY IT LOOKS LIKE THIS. The profile has two paths. The AI writer
   (profile-writer.v7.md) is the primary one, and its rules already cover
   this exactly - v7 was written on 2026-12-24 for the same complaint:
   "do not copy filler, hedges, stutters, typos, or fragments of
   unfinished sentences... never publish a half-sentence."

   But when the model has no key, times out, refuses, or returns something
   the sanitizer rejects, rulesSummaries() answers instead - and ITS
   about-you block is revoiceAboutYou(), which took the raw dictation and
   swapped the pronouns. Nothing else. So the fallback printed every
   stutter and every abandoned sentence.

   The fix is NOT another model call. It is that the fallback has to be
   presentable on its own, because it is what ships whenever the AI path
   fails. Every case below is a REAL line from the reported transcript.

   Nothing here may invent: these rules only DROP and DEDUPE the person's
   own words. An unfinished thought is removed, never completed.

   Run: node --test --experimental-strip-types tests/unit/revoice-dictation-cleanup.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { revoiceAboutYou } from "../../src/frontend/lib/profileText.ts";

describe("a false start keeps only the attempt the person finished", () => {
  test("the reported one: \"I'm I'm a I'm an aspiring actor\"", () => {
    const out = revoiceAboutYou("I'm I'm a I'm an aspiring actor.");
    assert.match(out, /you're an aspiring actor/i);
    assert.doesNotMatch(out, /you're\s+you're/i, "the stutter must not survive");
    assert.doesNotMatch(out, /a you're/i, "nor the abandoned article");
  });

  test("a comma-separated restart: \"I am, I am moving here to learn\"", () => {
    const out = revoiceAboutYou("I am, I am moving here to learn theater acting.");
    assert.match(out, /you are moving here to learn theater acting/i);
    assert.doesNotMatch(out, /you are,\s*you are/i);
  });

  test("a bare doubled word: \"I I do like\", \"to to drink\"", () => {
    const out = revoiceAboutYou("I I do like once a week to to drink latte.");
    assert.doesNotMatch(out, /\byou you\b/i);
    assert.doesNotMatch(out, /\bto to\b/i);
    assert.match(out, /you do like once a week to drink latte/i);
  });

  test("but a REAL repetition across a conjunction is left alone", () => {
    /* "You are quiet and you are reserved" is not a stutter - collapsing
       it would delete something she said. */
    const out = revoiceAboutYou("I am quiet and I am reserved.");
    assert.match(out, /you are quiet and you are reserved/i);
  });
});

describe("an unfinished sentence is dropped, never completed", () => {
  test("the reported one: \"I think the...\"", () => {
    const out = revoiceAboutYou("I think the... It is not a very big city.");
    assert.doesNotMatch(out, /you think the/i, "a half-sentence must not be published");
    assert.match(out, /it is not a very big city/i, "and the finished one must survive");
  });

  test("a trailing hedge: \"I love panipuri, normal, I mean,\"", () => {
    const out = revoiceAboutYou("I love chaat. I love panipuri, normal, I mean,");
    assert.match(out, /you love chaat/i);
    assert.doesNotMatch(out, /you mean,?\s*$/i);
  });

  test("a complete short answer is NOT mistaken for a fragment", () => {
    const out = revoiceAboutYou("Nobody. I'm coming on my own.");
    assert.match(out, /nobody/i, "a one-word answer can still be the whole answer");
    assert.match(out, /you're coming on your own/i);
  });

  test("nothing is invented to replace what was dropped", () => {
    const out = revoiceAboutYou("I think the...");
    assert.equal(out.trim(), "", "an abandoned thought leaves nothing, never a guess");
  });
});

describe("the whole reported transcript, end to end", () => {
  const REAL = [
    "I am, I am moving here to learn, theater acting from Barry John, and that is why I moved to Delhi.",
    "I think the... It is not a very big city.",
    "I like acting, and I'm aspiring to be an actor. I'm I'm a I'm an aspiring actor.",
    "Just green tea is okay. Otherwise, I I do like once a week to to drink latte.",
  ].join("\n");

  test("not one stutter or half-sentence survives", () => {
    const out = revoiceAboutYou(REAL);
    for (const bad of [
      /you're\s+you're/i, /you are,\s*you are/i, /\byou you\b/i, /\bto to\b/i,
      /you think the\b/i, /\ba you're\b/i,
    ]) assert.doesNotMatch(out, bad, `${bad} survived`);
  });

  test("and everything she actually said is still there", () => {
    const out = revoiceAboutYou(REAL);
    for (const kept of [
      /moving here to learn/i, /theater acting from Barry John/i,
      /not a very big city/i, /aspiring actor/i, /green tea/i, /latte/i,
    ]) assert.match(out, kept, `${kept} was lost`);
  });
});
