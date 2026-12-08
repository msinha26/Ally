/* An area the person typed must survive being typed.
 *
 * PM 2026-12-08: "When user tries to add 'Kalyanpur' and press ADD, the
 * entered Kalyanpur value vanishes from UI and doesnt get stored or
 * displayed on UI that it got saved." Both halves were true, for two
 * different reasons.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const ONB = F("app", "onboarding", "page.tsx");
const AREAS = F("lib", "areas.ts");
const ROUTE = F("app", "api", "onboarding", "complete", "route.ts");

describe("the typed area is visible", () => {
  test("THE UI HALF: the select had no option for the typed value", () => {
    /* value={multiNow[0]} with no matching <option> renders blank, so
       the value was held in state the control could not show. */
    assert.match(ONB, /!\(runtimeAreas \?\? \[\]\)\.includes\(v\)/);
    assert.match(ONB, /\{v\} — your own/);
  });

  test("Add REPLACES for the single-area question, never appends", () => {
    /* Appending would hold a second value the select cannot reach. */
    /* Restructured on 2026-12-08 when vetting arrived: home_area takes
       an early branch (a place name is never vetted) and REPLACES. */
    assert.match(ONB, /if \(q\.key === "home_area"\) \{\s*\n\s*setMulti\(\[v\]\);/);
  });

  test("the typed box is not gated on an EMPTY list", () => {
    /* Dwarka returns nothing and Calangute one area: a list that loaded
       is not a list that holds the person's own neighbourhood. */
    assert.match(ONB, /Not in the list\? Type your area/);
    assert.ok(!/runtimeAreas !== null && runtimeAreas\.length === 0 && \(\s*\n\s*<div style=\{\{ display: "flex", gap: 8 \}\}>\s*\n\s*<input/.test(ONB));
  });
});

describe("the typed area is stored", () => {
  test("THE STORE HALF: an unknown name was looked up and dropped", () => {
    assert.match(AREAS, /export async function registerTypedArea/);
    assert.match(ROUTE, /await areas\.registerTypedArea\(typedArea\)/);
  });

  test("it is GEOCODED, because a pin needs a centroid (rule 4)", () => {
    /* Distances, nearest-areas and match radii are all measured from it.
       An area with no position breaks all of them silently. */
    assert.match(AREAS, /locationRestriction/);
    assert.match(AREAS, /centroid: \{ lat: loc\.latitude, lng: loc\.longitude \}/);
  });

  test("searched inside the CITY's box, so a common name cannot wander", () => {
    assert.match(AREAS, /textQuery: `\$\{clean\}, \$\{city\.name\}`/);
    assert.match(AREAS, /low: \{ latitude: b\.south, longitude: b\.west \}/);
  });

  test("registered AFTER the answers are applied, or it searches the wrong city", () => {
    /* The registry searches the ACTIVE city, and that only becomes this
       person's city once their answers are applied. */
    const apply = ROUTE.indexOf("applyOnboardingAnswers(");
    const register = ROUTE.indexOf("registerTypedArea");
    assert.ok(apply > -1 && register > apply, "register must come after apply");
  });

  test("kept under the PERSON'S spelling, not Google's", () => {
    assert.match(AREAS, /name: clean,/);
  });

  test("nothing is invented when it cannot be placed", () => {
    assert.match(AREAS, /if \(typeof loc\?\.latitude !== "number".*\) return null;/);
    assert.match(ROUTE, /if \(placed\) setHomeAreaIfUnset\(placed\.id\)/);
  });

  test("it only ever fills a gap, never overwrites a real pick", () => {
    assert.match(F("lib", "store.ts"), /if \(u\.homeAreaId\) return;/);
  });

  test("'Not sure yet' is a real answer, never geocoded", () => {
    assert.match(ROUTE, /typedArea !== "Not sure yet"/);
  });
});
