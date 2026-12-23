/* PM 2026-12-20: "Check the logic behind surfacing the question 'What is
   your native place?' - user had already specified the native place in
   Tell Me About Yourself."
 
   placeAnswer matches the app's CLOSED state and city lists and drops
   anything it cannot place, so the answer was never pinned and the
   question came round again. Two different things were happening:
 
     "Meghpar, Gujarat"  ->  "Gujarat"   the town thrown away
     "Meghpar"           ->  ""          the whole answer thrown away
 
   The first is the bug fixed here, and it is the sanitiser being STRICTER
   THAN THE SCREEN: that screen offers a type-your-own-city box precisely
   so an unlisted town passes (PM 2026-12-03, "all the cities are not
   listed"), and isRealPlace validates a real state with the person's own
   words as the city. So a town the list does not carry is a perfectly
   good answer - it just has to be kept.
 
   Note what is being parsed. `said` is the MODEL's extracted native_place
   field, not her sentence: reading the state out of a value the review
   already structured is the same discipline as the moved_reason codes,
   not a deterministic reading of free text (PM rule 2026-12-04). */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { placeAnswer } from "../../src/frontend/lib/onboarding.ts";

describe("a town the list does not carry is still an answer", () => {
  test("THE REPORTED CASE: the town survives when the state is named", () => {
    assert.equal(placeAnswer("Meghpar, Gujarat"), "Meghpar, Gujarat");
    assert.equal(placeAnswer("I am originally from Meghpar, Gujarat"), "Meghpar, Gujarat");
  });

  test("ONLY a comma names a town - prose is never guessed at", () => {
    /* "I grew up in West Bengal" has no town in it, and a looser rule read
       "up" as one. The comma is the one separator that means "this is the
       place, that is its state". Without it the state alone stands, which
       is lossy and safe. */
    assert.equal(placeAnswer("from Sikka, Gujarat"), "Sikka, Gujarat");
    assert.equal(placeAnswer("I grew up in West Bengal"), "West Bengal");
    assert.equal(placeAnswer("Meghpar in Gujarat"), "Gujarat");
  });

  test("a listed city still wins, exactly as before", () => {
    assert.equal(placeAnswer("I am from Kollam"), "Kollam, Kerala");
    assert.equal(placeAnswer("originally from Jamnagar"), "Jamnagar, Gujarat");
    assert.equal(placeAnswer("I am originally from Gurugram"), "Gurugram, Haryana");
  });

  test("a state with no town named keeps the state alone", () => {
    /* The first dropdown fills and the second waits - unchanged. */
    assert.equal(placeAnswer("I am from a village in Kerala"), "Kerala");
    assert.equal(placeAnswer("Gujarat"), "Gujarat");
  });

  test("nothing placeable is still nothing - never a guess", () => {
    /* No state named and no listed city: Ally cannot tell which state the
       town is in, and the screen needs one. Asking is the honest answer. */
    assert.equal(placeAnswer("Meghpar"), "");
    assert.equal(placeAnswer(""), "");
    assert.equal(placeAnswer("somewhere nice"), "");
  });

  test("a town that is only noise is not kept", () => {
    /* Punctuation, a stray preposition, or one letter is not a place. */
    assert.equal(placeAnswer("in Gujarat"), "Gujarat");
    assert.equal(placeAnswer("- , Gujarat"), "Gujarat");
    assert.equal(placeAnswer("x Gujarat"), "Gujarat");
    assert.equal(placeAnswer("my native place, Gujarat"), "Gujarat");
    assert.equal(placeAnswer("I am from here, Gujarat"), "Gujarat");
  });

  test("the kept town is bounded, not a whole sentence", () => {
    const long = placeAnswer(`${"a".repeat(200)}, Gujarat`);
    assert.ok(long.endsWith(", Gujarat") || long === "Gujarat");
    assert.ok(long.length < 90, `kept too much: ${long.length}`);
  });
});
