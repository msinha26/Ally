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
    assert.match(ONB, /\{v\} - your own/);
  });

  test("Add APPENDS on the multiselect, capped at five (PM 2026-12-09)", () => {
    /* SUPERSEDED: the single-area REPLACE of 2026-12-08 (PM rule
       2026-12-09, verbatim: "WHAT AREAS ARE YOU PLANNING TO SAY AT
       SHOULD BE A MULTISELECT OPTION ALLOWING USER TO SELECT MAX 5
       AREAS"). The question is a multiselect now, so Add appends,
       "Not sure yet" is dropped when a real area arrives, and the
       list never passes five. */
    /* CHANGED 2026-12-14: the typed text is SPLIT first - "Tenning,
       Athibung" is two areas, one per row (PM bug 2) - and the areas a
       person typed are kept in their own list so deselecting cannot
       delete them (PM bug 1). Add still appends, still drops "Not sure
       yet", still caps at five. */
    assert.match(ONB, /if \(q\.key === "home_area"\) \{[\s\S]{0,600}?setMulti\(\(m\) =>/);
    assert.match(ONB, /setOwnAreas\(\(o\) => \[\.\.\.new Set\(\[\.\.\.o, \.\.\.typed\]\)\]\)/);
    assert.match(ONB, /\[\.\.\.new Set\(\[\.\.\.m\.filter\(\(x\) => x !== "Not sure yet"\), \.\.\.typed\]\)\]\.slice\(0, 5\),/);
  });

  test("THE BOX IS THE ERROR PATH ONLY: Add and the text box exist only when the dropdown is empty from a backend failure (PM 2026-12-08)", () => {
    /* PM rule 2026-12-08, verbatim: "Any random area MUST not be allowed
       to be added. Enable ADD and text box ONLY if downdown is empty due
       to any error in backend." This RETIRES the earlier reasoning here
       (Dwarka returns nothing, Calangute one area): a list that loaded
       non-empty is the whole answer surface now, and no typed area can
       be added to it. */
    assert.match(ONB, /runtimeAreas !== null && runtimeAreas\.length === 0 && \(/);
    assert.ok(!/Not in the list\? Type your area/.test(ONB), "the box must say the list didn't load, not that the person may add around it");
    const gate = ONB.indexOf("runtimeAreas !== null && runtimeAreas.length === 0 && (");
    const box = ONB.indexOf(`placeholder={\`\${answers.city}'s area list didn't load`);
    assert.ok(gate > -1 && box > gate, "the typed box must sit behind the empty-list gate");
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
    assert.match(AREAS, /centroid: \{ lat: point\.lat, lng: point\.lng \}/);
    /* Keyless fallback: without a Google key the typed area is still
       placed, via OSM's own geocoder (PM report 2026-12-15, Along). */
    assert.match(AREAS, /nominatimSearchFirst/);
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
    /* No geocoder answer, or an answer outside the city's own box: no pin. */
    assert.match(AREAS, /!point \|\|[\s\S]*?return null;/);
    assert.match(ROUTE, /if \(placed\) setHomeAreaIfUnset\(placed\.id\)/);
  });

  test("it only ever fills a gap, never overwrites a real pick", () => {
    assert.match(F("lib", "store.ts"), /if \(u\.homeAreaId\) return;/);
  });

  test("'Not sure yet' is a real answer, never geocoded", () => {
    /* CHANGED 2026-12-09 (PM rule: multiselect, max 5): the single
       typedArea string is a filtered LIST now, so the exclusion lives
       in the filter. */
    assert.match(ROUTE, /\.filter\(\(x\) => x && x !== "Not sure yet"\)/);
  });
});
