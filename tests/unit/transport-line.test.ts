/* A station is called what the API says it is.
 *
 * PM report 2026-12-07: a card called Baghajatin "a metro stop for getting
 * across the city". Baghajatin has no metro - it is a suburban railway halt
 * on the Sealdah Main line, and the nearest metro is Kavi Subhash about 3 km
 * away. Google's own type for it is `train_station`. One regex mapped metro,
 * subway, transit, train_station and transport all to "A metro stop", so the
 * card contradicted the categories it is built from (PRD 13.2) and invented
 * a station that does not exist (constitution rule 1).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { usefulFor } from "../../src/frontend/lib/format.ts";

describe("usefulFor names the right kind of station", () => {
  test("THE REPORT: Baghajatin is a railway station, not a metro stop", () => {
    const line = usefulFor(["train_station", "transit_station", "point_of_interest"]);
    assert.match(line, /railway station/);
    assert.doesNotMatch(line, /metro/i);
  });

  test("specificity beats the order Google happens to list categories in", () => {
    /* The old loop ran category-outer, so whichever came first decided.
       A railway halt returns BOTH train_station and transit_station. */
    const a = usefulFor(["transit_station", "train_station"]);
    const b = usefulFor(["train_station", "transit_station"]);
    assert.equal(a, b);
    assert.match(a, /railway station/);
  });

  test("a real metro is still a metro", () => {
    assert.match(usefulFor(["subway_station", "transit_station"]), /metro station/);
  });

  test("each mode gets its own words", () => {
    assert.match(usefulFor(["bus_station"]), /bus stop/);
    assert.match(usefulFor(["light_rail_station"]), /tram stop/);
    assert.match(usefulFor(["taxi_stand"]), /taxi stand/);
    assert.match(usefulFor(["ferry_terminal"]), /ferry/);
  });

  test("an unspecified transit stop names no mode at all", () => {
    const line = usefulFor(["transit_station"]);
    assert.match(line, /public transport stop/);
    for (const mode of [/metro/i, /railway/i, /\bbus\b/i, /tram/i]) {
      assert.doesNotMatch(line, mode, "it must not guess which mode");
    }
  });

  test("a sandwich shop is never a station", () => {
    assert.doesNotMatch(usefulFor(["sandwich_shop", "restaurant"]), /station|metro/i);
  });

  test("non-transport categories are untouched", () => {
    assert.match(usefulFor(["pharmacy"]), /Medicines/);
    assert.match(usefulFor(["park"]), /open air/);
    assert.match(usefulFor(["cafe"]), /Coffee/);
  });
});
