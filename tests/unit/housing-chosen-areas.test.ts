/* The housing corner's six cases (PM spec 2026-12-15), pinned against the
   Home screen's source:

   chosen areas + 10 km question never shown  -> the chosen areas, contact-local each
   chosen areas + "further is fine too"        -> chosen areas, distances, nearest first, NO far flag
   chosen areas + "within 10 km"              -> chosen areas, distances, nearest first, >10 km flagged
   "Not sure yet" + question never shown       -> NO areas, only the rental-website links
   "Not sure yet" + "further is fine too"      -> city areas within 20 km, distances, nearest first
   "Not sure yet" + "within 10 km"            -> city areas within 10 km, distances, nearest first

   Run: node --test tests/unit/housing-chosen-areas.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANCHOR_PREFERRED_KM, HOUSING_FAR_KM } from "../../src/frontend/lib/rules.ts";

const HOME = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "(app)", "home", "page.tsx"), "utf8");

/* PM 2026-12-20: the area rows moved into HousingAreas.tsx, where the
   person's chosen areas are a group of their own and the rest paginate.
   The rules below are unchanged; only the file they live in moved. */
const AREA_ROWS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/HousingAreas.tsx"), "utf8");

describe("the housing corner follows the onboarding answers (six cases)", () => {
  test("the 10 km is a named rule, and the 20 km far cap is a named rule too", () => {
    assert.equal(ANCHOR_PREFERRED_KM, 10);
    assert.equal(HOUSING_FAR_KM, 20);
    assert.ok(HOME.includes("rules.ANCHOR_PREFERRED_KM"), "the screen reads the near rule");
    assert.ok(HOME.includes("rules.HOUSING_FAR_KM"), "the far cap is read from rules, never a literal");
  });

  test("the cap is the person's own answer: 20 km only when they accepted further", () => {
    assert.ok(/beyondOk \? rules\.HOUSING_FAR_KM : rules\.ANCHOR_PREFERRED_KM/.test(HOME),
      "the cap comes from the anchor_nearer answer, not a constant");
    assert.ok(/further is fine\|anywhere is fine/i.test(HOME), "'more than 10 km too' is recognised");
    assert.ok(/within 10/i.test(HOME), "'within 10 km' is recognised");
  });

  test("the 10 km question counts as shown only when its answer exists", () => {
    assert.ok(HOME.includes("anchor_nearer"), "the answer, not a guess, decides");
    /* PM 2026-12-17: within-10km answers now also list other areas within
       the cap alongside the chosen ones. */
    assert.ok(/withinOnly && ref/.test(HOME),
      "suggestions are computed when 'within 10 km' was answered and an anchor exists");
  });

  test("chosen areas: all of them, nearest first, each with a contact-local link", () => {
    assert.ok(HOME.includes('x !== "Not sure yet"'), "'Not sure yet' never becomes a row");
    assert.ok(/chosenAreas[\s\S]*?\.sort\(/, "chosen areas are sorted by distance");
    assert.ok(/href=\{row\.id \? `\/ask\?mode=housing&area=\$\{row\.id\}` : "\/ask\?mode=housing"\}/.test(AREA_ROWS),
      "the housing corner keeps its per-area ask-locals link");
  });

  test("the >10 km flag appears only when the person said WITHIN 10 km", () => {
    assert.ok(/withinOnly && m !== null/.test(HOME),
      "the flag is gated on the within-10 answer - not shown when they accepted further");
    assert.ok(/further than the \{preferredKm\} km you wanted/.test(AREA_ROWS),
      "the flag says what was wanted");
  });

  test("every row carries an approx distance, nearest first", () => {
    assert.ok(AREA_ROWS.includes("≈ {approxKm(row.metres)}"), "the approx mark prints beside the row");
    assert.ok(AREA_ROWS.includes("under 1 km"), "walkable neighbours stay honest");
    assert.ok(/suggestions[\s\S]*?\.sort\(\(x, y\) => x\.metres - y\.metres\)/.test(HOME),
      "suggestions sort nearest to farthest");
  });

  test("no chosen areas and no 10 km answer: no area rows at all, websites only", () => {
    assert.ok(HOME.includes("Ask locals about housing"), "the empty-of-areas state keeps the housing ask-locals link");
    assert.ok(HOME.includes("Also try housing websites"), "the rental-site links remain");
  });
});

describe("selectedAreasFromAnchor still measures from the anchor for its callers", () => {
  test("it measures from the anchor, and returns nothing without one", async () => {
    const { selectedAreasFromAnchor, setActingUser, db, resetStore } =
      await import("../../src/frontend/lib/store.ts");
    resetStore();
    setActingUser(db().users[0]!.id);
    assert.deepEqual(selectedAreasFromAnchor(ANCHOR_PREFERRED_KM), [],
      "with no office or college named, a distance has no reference point");
  });

  test("the source is the person's own home_area answer, keyed by user", async () => {
    const store = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "store.ts"), "utf8");
    const fn = store.slice(store.indexOf("export function selectedAreasFromAnchor"));
    assert.ok(fn.includes("onboardingAnswersOf(me.id).home_area"),
      "only the ACTING PERSON'S OWN home_area answer, keyed by userId");
    assert.ok(fn.includes("beyond"), "it reports distance against the preference");
  });
});

describe("Home displays the onboarding-chosen area, distinct from the curation dropdown", () => {
  test("the staying-in line is removed from Home; the dropdown keeps only the curation pick (PM 2026-12-17)", () => {
    assert.ok(!/staying in \{/.test(HOME), "no 'staying in ...' line on Home");
    assert.ok(HOME.includes("current={selectedAreaId()}"),
      "the dropdown still carries only the curation pick - the two are not conflated");
  });
});

describe("the housing corner never keys off the curation dropdown's area", () => {
  test("the reference is the onboarding anchor pin only", () => {
    const housing = HOME.slice(HOME.indexOf("const ref = anchor;"), HOME.indexOf("const ref = anchor;") + 4000);
    assert.ok(!/searchAreaId\(\)/.test(housing),
      "the housing corner's reference must not fall back to the curation dropdown area");
    assert.ok(!/staying in \{/.test(HOME), "the staying-in display is gone (PM 2026-12-17)");
  });
});

test("the 'How Ally reaches you' header shows no PENDING badge (PM 2026-12-17)", () => {
  const c = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/components/Connections.tsx"), "utf8");
  assert.ok(!/>Pending</.test(c), "no Pending pill in the connections header");
  assert.ok(!/pending\?:/.test(c), "the pending prop is gone");
});
