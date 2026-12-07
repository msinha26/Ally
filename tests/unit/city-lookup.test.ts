/* The city a person typed must resolve to the city they meant.
 *
 * PM 2026-12-07: "is the area dropdown now getting populated correctly with
 * all the areas in the city?" It was not. A person in Visakhapatnam was
 * served 305 Bengaluru areas.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cityByName } from "../../src/frontend/lib/cities.ts";

describe("cityByName understands what onboarding stores", () => {
  test("THE BUG: the stored form is \"City, State\" and resolved to nothing", () => {
    /* The city picker builds the answer that way so the state is never
       ambiguous. cityByName matched a BARE name only, so the answer
       resolved to undefined, applyOnboardingAnswers ignored it ("an
       unknown city name is ignored, never coerced"), and the person kept
       the default city.

       So NO ONE'S city was ever set from onboarding. It looked right for
       Bengaluru only because Bengaluru is the default - the one city
       whose users could not see the bug. */
    assert.equal(cityByName("Visakhapatnam, Andhra Pradesh")?.id, "city-vtz");
    assert.equal(cityByName("Bengaluru, Karnataka")?.id, "city-blr");
  });

  test("a bare name still works, because other callers pass one", () => {
    assert.equal(cityByName("Visakhapatnam")?.id, "city-vtz");
    assert.equal(cityByName("Bengaluru")?.id, "city-blr");
  });

  test("the state must MATCH when it is given", () => {
    /* There is a Hyderabad in Telangana and one in Sindh. Matching on the
       city half alone would hand back whichever the registry held. */
    assert.equal(cityByName("Visakhapatnam, Karnataka"), undefined);
    assert.equal(cityByName("Bengaluru, Kerala"), undefined);
  });

  test("case and spacing are forgiven, in both halves", () => {
    assert.equal(cityByName("  Visakhapatnam ,  andhra pradesh  ")?.id, "city-vtz");
    assert.equal(cityByName("bengaluru,KARNATAKA")?.id, "city-blr");
  });

  test("an unknown city is still undefined, never coerced to the default", () => {
    assert.equal(cityByName("Nowhere, Nowhere"), undefined);
    assert.equal(cityByName(""), undefined);
    assert.equal(cityByName(", Karnataka"), undefined);
  });
});
