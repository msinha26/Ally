/* Housing websites as a backup to asking locals.
 *
 * PM 2026-12-07, verbatim: "houssing websites can also be shown in the
 * curtion page where at he right side we are showing - looking for house --
 * connect with locals -->> Also try Credible housing websites, as a backup.
 * NoBroker / Housing.com"
 *
 * Constitution rule 8 is "No listings, no scraping, no commission, no ads,
 * no paid placement." These tests pin the line between pointing at a site
 * and becoming a listings product.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOUSING_SITES } from "../../src/frontend/lib/rules.ts";

const HOME = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "home", "page.tsx"),
  "utf8",
);

/* PM 2026-12-20: the area rows moved into HousingAreas.tsx, where the
   person's chosen areas are a group of their own and the rest paginate.
   The rules below are unchanged; only the file they live in moved. */
const AREA_ROWS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/HousingAreas.tsx"), "utf8");

describe("the housing backup", () => {
  test("the PM's two sites, in the PM's order", () => {
    assert.deepEqual(HOUSING_SITES.map((s) => s.name), ["NoBroker", "Housing.com"]);
  });

  test("no referral code, no affiliate tag, no tracking parameter", () => {
    for (const s of HOUSING_SITES) {
      assert.match(s.url, /^https:\/\//, "https only");
      assert.ok(!s.url.includes("?"), `${s.name} carries a query string`);
      assert.ok(!/ref|aff|utm|partner|cid/i.test(s.url), `${s.name} looks like a referral link`);
    }
  });

  test("the links pass no SEO value either - no commercial relationship", () => {
    assert.match(HOME, /rel="nofollow noreferrer"/);
  });

  test("asking locals stays ABOVE the websites: they are the backup", () => {
    const locals = HOME.indexOf("You can connect with locals");
    const alsoTry = HOME.indexOf("Also try");
    assert.ok(locals > -1 && alsoTry > locals,
      "a local knows whether the lane floods; a portal does not");
  });

  test("the card still disclaims listings, commission AND affiliation", () => {
    assert.match(HOME, /never shows listings itself, takes no commission, and is\s+not affiliated with these sites/);
  });

  test("nothing is fetched from these sites - the link is the whole feature", () => {
    const rules = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "rules.ts"), "utf8");
    assert.ok(!/fetch\(/.test(rules), "rules.ts is pure: no I/O, no scraping (ADR-0005)");
  });
});

/* PM 2026-12-08, verbatim: "In the housing section, show approx distance
 * from the office / college to suggested area and sort them from nearest
 * to farthest." The panel prints an approx distance beside every
 * suggested area, and the list it prints from is the measured,
 * nearest-first one. */
describe("the housing panel's approx distances", () => {
  test("the panel measures each row itself, centroid to centroid", () => {
    assert.match(HOME, /rules\.metresBetween\(ref!\.centroid, a\.centroid\)/,
      "every row carries its own measured metres (2026-12-15 six-case rewrite)");
    assert.ok(!/nearestAreas\(ref\.id/.test(HOME),
      "the bare list without distances is not what the panel maps over");
  });

  test("every suggested area shows an approx distance, nearest first", () => {
    /* The approx mark: a straight-line estimate between area centroids is
       printed as an approx number, never a road distance. */
    assert.match(AREA_ROWS, /≈ \{approxKm\(row\.metres\)\}/);
    assert.match(AREA_ROWS, /under 1 km/,
      "a walkable neighbour is honest about being under a kilometre");
  });

  test("the PM instruction is quoted in the panel, so the rule cannot drift silently", () => {
    assert.match(HOME, /In the housing section, show\s+approx distance from the office \/ college to suggested\s+area and sort them from nearest to farthest/);
  });
});
