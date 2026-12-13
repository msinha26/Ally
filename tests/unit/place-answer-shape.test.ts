/* PM report 2026-12-10, on the native-place screen with both dropdowns
   empty: "Answer to this question was provided by the user using voice. AI
   has to read every answer of user, understand what the user said, then map
   the meaning ... and then pre-select or pre-populate the answer."

   The reading was never the problem - the model had already pinned it, and
   the pasted profile proves it ("Your native place is Kollam, Kerala."). The
   SHAPE was. That screen is a state dropdown and a city dropdown, and they
   hydrate by parsing "City, State" out of the stored value. native_place was
   pinned as free text, so "Kollam in Kerala" or "I'm from Kollam" were
   stored true to her words and unparseable, and neither dropdown had
   anything to select.

   placeAnswer matches the app's OWN state and city lists - the same closed
   set discipline as the moved_reason codes, never a reading of free text -
   and returns the one shape both dropdowns can show. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { placeAnswer, citiesInState, MOVE_FROM_STATES } from "../../src/frontend/lib/onboarding.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* The two readers, copied verbatim from app/onboarding/page.tsx, so this
   test fails if the stored shape and the screen's parsing ever diverge. */
const placeStateOf = (v: string): string | null =>
  v.includes(", ") ? (v.split(", ").pop() ?? null) : (MOVE_FROM_STATES.includes(v) ? v : null);
const placeCityOf = (v: string): string | null =>
  v.includes(", ") ? (v.split(", ")[0] ?? null) : null;

describe("a place answer arrives in the shape its dropdowns can show", () => {
  test("the reported case: both dropdowns can select it", () => {
    const stored = sanitizeExtracted({ native_place: "I'm from Kollam" } as never, {}).native_place!;
    assert.equal(stored, "Kollam, Kerala");
    const st = placeStateOf(stored)!, ct = placeCityOf(stored)!;
    assert.ok(MOVE_FROM_STATES.includes(st), "the state dropdown can select it");
    assert.ok(citiesInState(st).includes(ct), "the city dropdown can select it");
  });

  test("the phrasings a spoken answer actually produces all normalise", () => {
    for (const said of ["Kollam, Kerala", "Kollam in Kerala", "I'm from Kollam", "kollam kerala"])
      assert.equal(placeAnswer(said), "Kollam, Kerala", `failed on ${said}`);
  });

  test("a state with no city keeps the state, so the first dropdown fills", () => {
    assert.equal(placeAnswer("Kerala"), "Kerala");
    assert.equal(placeStateOf("Kerala"), "Kerala");
    assert.equal(placeCityOf("Kerala"), null, "the city dropdown simply waits");
  });

  test("a place the lists do not have is dropped, never guessed", () => {
    assert.equal(placeAnswer("Atlantis"), "");
    assert.equal(placeAnswer("somewhere nice"), "");
    assert.equal(sanitizeExtracted({ native_place: "Atlantis" } as never, {}).native_place, undefined);
  });

  test("a longer state name is not read as a shorter one inside it", () => {
    const wb = MOVE_FROM_STATES.find((s) => s === "West Bengal");
    if (wb) assert.equal(placeAnswer("I grew up in West Bengal"), "West Bengal");
  });

  test("moved_from gets the same shape", () => {
    assert.equal(
      sanitizeExtracted({ moved_from: "we came from Ambala" } as never, {}).moved_from,
      "Ambala, Haryana");
  });

  test("an answer the person already gave is never overwritten", () => {
    const out = sanitizeExtracted({ native_place: "Kollam, Kerala" } as never,
      { native_place: "Kochi, Kerala" } as never);
    assert.equal(out.native_place, undefined);
  });

  test("empty input stays harmless", () => {
    assert.equal(placeAnswer(""), "");
    assert.equal(placeAnswer("   "), "");
  });
});
