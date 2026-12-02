/* Travel time per mode, and the one-line brief of what a place is for.
 *
 * Run: node --test tests/unit/travel-and-brief.test.ts
 *
 * Two screens depend on these helpers: the pick card's meta line ("4 min away
 * by 2-wheeler") and the pick detail's brief. The mode is the part that makes
 * a time useful, so the policy is asserted, not implied.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  formatTravel, preferredTravelMode, usefulFor, TRAVEL_MODE_LABEL,
} from "../../src/frontend/lib/format.ts";

describe("formatTravel", () => {
  test("a time names the mode it was measured in", () => {
    assert.equal(formatTravel(720, "twoWheeler"), "12 min away by 2-wheeler");
    assert.equal(formatTravel(600, "walk"), "10 min away by walk");
    assert.equal(formatTravel(1200, "car"), "20 min away by car");
  });

  test("an estimate is labelled, after the mode", () => {
    assert.equal(formatTravel(720, "twoWheeler", true), "12 min away by 2-wheeler (estimated)");
  });

  test("no mode still renders a bare time, and no time renders nothing", () => {
    assert.equal(formatTravel(720, null), "12 min away");
    assert.equal(formatTravel(null, "walk"), "");
    assert.equal(formatTravel(undefined), "");
  });

  test("the label set is exactly the three ways around the city", () => {
    assert.deepEqual(Object.keys(TRAVEL_MODE_LABEL).sort(), ["car", "twoWheeler", "walk"]);
  });
});

describe("preferredTravelMode", () => {
  test("a genuinely walkable distance walks", () => {
    const r = preferredTravelMode({ walk: 700, twoWheeler: 120, car: 150 });
    assert.deepEqual(r, { mode: "walk", seconds: 700 });
  });

  test("past 15 minutes on foot, the 2-wheeler is the everyday answer", () => {
    const r = preferredTravelMode({ walk: 1900, twoWheeler: 600, car: 900 });
    assert.deepEqual(r, { mode: "twoWheeler", seconds: 600 });
  });

  test("without a 2-wheeler time the car answers", () => {
    const r = preferredTravelMode({ walk: 1900, twoWheeler: null, car: 900 });
    assert.deepEqual(r, { mode: "car", seconds: 900 });
  });

  test("a long walk beats no answer at all", () => {
    const r = preferredTravelMode({ walk: 4200, twoWheeler: null, car: null });
    assert.deepEqual(r, { mode: "walk", seconds: 4200 });
  });

  test("no mode answered means null, and the card shows only the distance", () => {
    assert.equal(preferredTravelMode({ walk: null, twoWheeler: null, car: null }), null);
  });
});

describe("usefulFor", () => {
  test("a metro station is called a metro station, from the API's category", () => {
    assert.match(usefulFor(["metro_station", "transit"]), /metro/);
  });

  test("what a grocery is for comes from its category", () => {
    assert.match(usefulFor(["grocery", "supermarket"]), /groceries|produce/i);
  });

  test("an unknown category falls to the API's own review summary, not a guess", () => {
    assert.equal(usefulFor(["curated_thing"], " reviewers say the filter coffee is the point "),
      "reviewers say the filter coffee is the point");
  });

  test("nothing known still says something honest", () => {
    assert.equal(typeof usefulFor([]), "string");
    assert.ok(usefulFor([]).length > 0);
  });

  test("the categories are matched on their own text, case-insensitively", () => {
    assert.match(usefulFor(["Gym"]), /workout/i);
  });
});
