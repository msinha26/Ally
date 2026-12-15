/* PM rules 2026-12-10 on the housing panel.

   First: "we should also list, after this ... the selected area and the
   distance from the office address ... and then say contact local ... it
   will give the user visibility into the areas that we are suggesting
   within 10 kilometers and the area that they selected which is not
   exactly within 10 kilometers, it could be farther, and then they can
   decide whether they want to remain in that area ... or they are okay to
   consider other areas which are nearer."

   Then, narrowing it: "shown beyond 10 km ONLY IF USER INFORMED DURING
   ONBOARDING THAT HE / SHE SELECTED LOCATION TO STAY AND THAT LOCATION IF
   BEYOND 10 KM. NEVER SHOW LOCATION GREATER THAN 10 KM IF USER NEVER
   MENTIONED ANY LOCATION GREATER THAN 10 KM DURING ONBOARDING."

   Two different lists, two different rules, and the second is the one
   easily got wrong: what Ally SUGGESTS is capped at 10 km, and only an
   area the person chose themselves may appear past it. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANCHOR_PREFERRED_KM } from "../../src/frontend/lib/rules.ts";

const HOME = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "(app)", "home", "page.tsx"), "utf8");

describe("what the housing panel may suggest, and what it must show", () => {
  test("the 10 km is a named rule in code, not a number in a screen", () => {
    assert.equal(ANCHOR_PREFERRED_KM, 10);
    assert.ok(HOME.includes("rules.ANCHOR_PREFERRED_KM"),
      "the screen reads the rule; a fixed rule never lives in a component");
    assert.ok(!/\b10 \* 1000\b/.test(HOME), "no hard-coded 10 km anywhere on the screen");
  });

  test("SUGGESTIONS are capped at the preference", () => {
    assert.ok(HOME.includes("metres <= rules.ANCHOR_PREFERRED_KM * 1000"),
      "nearestAreas returns the three nearest WHATEVER their distance - in a small "
      + "city the third can be well past 10 km, and suggesting it breaks the rule");
  });

  test("the area the person CHOSE is shown whatever its distance", () => {
    const at = HOME.indexOf("chosen.map(");
    assert.ok(at > 0, "the chosen areas are rendered");
    const block = HOME.slice(at, at + 900);
    assert.ok(!/ANCHOR_PREFERRED_KM \* 1000/.test(block),
      "a chosen area is never filtered out for being far - being far is the point");
    assert.ok(/beyond &&/.test(block), "but it is labelled when it is beyond what they wanted");
  });

  test("each chosen area carries its distance and a way to reach a local", () => {
    const at = HOME.indexOf("chosen.map(");
    const block = HOME.slice(at, at + 900);
    assert.ok(/approxKm\(metres\)/.test(block), "the distance from the office is printed");
    assert.ok(/Ask locals/.test(block), "and the contact-a-local link the PM asked for");
  });

  test("the empty state only shows when BOTH lists are empty", () => {
    assert.ok(HOME.includes("near.length === 0 && chosen.length === 0"),
      "a person with a chosen area must not be told there is nothing");
  });
});

describe("selectedAreasFromAnchor only ever returns the person's own areas", () => {
  test("it measures from the anchor, and returns nothing without one", async () => {
    /* It runs behind requireUser on the Home screen, so an acting user is
       its contract, not an optional extra - currentUser() throwing without
       one is correct and is not swallowed here. */
    const { selectedAreasFromAnchor, setActingUser, db, resetStore } =
      await import("../../src/frontend/lib/store.ts");
    resetStore();
    setActingUser(db().users[0]!.id);
    assert.deepEqual(selectedAreasFromAnchor(ANCHOR_PREFERRED_KM), [],
      "with no office or college named, a distance has no reference point "
      + "and a number with no meaning is exactly what rule 1 forbids");
  });

  test("the source is the person's own home_area answer", async () => {
    const store = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "store.ts"), "utf8");
    const fn = store.slice(store.indexOf("export function selectedAreasFromAnchor"));
    assert.ok(fn.includes("onboardingAnswersOf(me.id).home_area"),
      "only the ACTING PERSON'S OWN home_area answer, keyed by userId - "
      + "never another user's row, never a list Ally picked");
    assert.ok(fn.includes("beyond"), "it reports distance against the preference");
    assert.ok(!/\.filter\([^)]*beyond/.test(fn.slice(0, 1800)),
      "and never filters on it");
  });
});
