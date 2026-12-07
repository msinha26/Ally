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
