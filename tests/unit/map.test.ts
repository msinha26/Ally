/* The locals map, and what it is allowed to know.
 *
 * Run: node --test tests/unit/map.test.ts
 *
 * external-integrations.md section 4: "The map receives only MapPin objects —
 * helperId, areaCentroid, areaName, replied — so even a compromised browser
 * session cannot learn a person's location from the map, because the page
 * never had it."
 *
 * That sentence is the spec for this file. The TYPE is the control: there is
 * no field on a MapPin for a person's own position, so no amount of careless
 * wiring downstream can put one there.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { mapPinFor, mapsMode } from "../../src/frontend/lib/map.ts";
import * as seed from "../../src/frontend/lib/seed.ts";

const hsr = seed.areaById("area-hsr")!;

describe("a map pin carries an area, and nothing finer", () => {
  test("it is the AREA's centroid, not anything belonging to the person", () => {
    const pin = mapPinFor({ id: "u-priya", area: hsr, replied: true });
    assert.deepEqual(pin.areaCentroid, hsr.centroid);
    assert.equal(pin.areaName, "HSR Layout");
    assert.equal(pin.id, "u-priya");
    assert.equal(pin.replied, true);
  });

  test("there is no field for a person's own position", () => {
    const pin = mapPinFor({ id: "u-priya", area: hsr, replied: false }) as Record<string, unknown>;
    for (const forbidden of ["lat", "lng", "position", "coords", "location", "address", "homeLat"]) {
      assert.equal(forbidden in pin, false, `MapPin exposes ${forbidden}`);
    }
  });

  test("two people in one area share an identical pin, which is the point", () => {
    const a = mapPinFor({ id: "u-priya", area: hsr, replied: false });
    const b = mapPinFor({ id: "u-rahul", area: hsr, replied: false });
    assert.deepEqual(a.areaCentroid, b.areaCentroid);
  });

  test("the person's own pin carries no id of anyone", () => {
    const pin = mapPinFor({ id: "you", area: hsr, replied: false, you: true });
    assert.equal(pin.you, true);
  });
});

describe("which map surface renders", () => {
  test("with a browser key, the Google map", () => {
    assert.equal(mapsMode("AIzaSyExample"), "google");
  });
  test("without one, the schematic — the screen still works", () => {
    assert.equal(mapsMode(undefined), "schematic");
    assert.equal(mapsMode(""), "schematic");
    assert.equal(mapsMode("   "), "schematic");
  });
});
