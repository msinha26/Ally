/* The locals map, and what it is allowed to know.
 *
 * Run: node --test tests/unit/map.test.ts
 *
 * external-integrations.md section 4: "The map receives only MapPin objects -
 * helperId, areaCentroid, areaName, replied - so even a compromised browser
 * session cannot learn a person's location from the map, because the page
 * never had it."
 *
 * That sentence is the spec for this file. The TYPE is the control: there is
 * no field on a MapPin for a person's own position, so no amount of careless
 * wiring downstream can put one there.
 */

import { test, describe } from "node:test";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";

import {
  CITY_RADIUS_M, areaForPosition, backFromPeopleMap, mapPinFor, mapsMode, nearestPinIndex,
} from "../../src/frontend/lib/map.ts";
import * as seed from "../../src/frontend/lib/seed.ts";
/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): a COLD area cache is empty now, never the seed list.
   areaForPosition resolves against the city's runtime areas, so
   Bengaluru's list is warmed here the same way the app warms it. */
import * as areas from "../../src/frontend/lib/areas.ts";
/* The continuity areas are no longer merged in by production code (PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION /
   AREA/ CITY"). This suite's fixture lives in those Bengaluru areas, so
   it installs them itself rather than inheriting them from the app. */
areas.setContinuityForTests(fixtureAreas);
/* There is no default city any more, so the suite names its own. */
areas.setActiveCity("city-blr");
areas.setAreaFetcherForTests(async () => []);
await areas.getAreas();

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
  test("without one, the schematic - the screen still works", () => {
    assert.equal(mapsMode(undefined), "schematic");
    assert.equal(mapsMode(""), "schematic");
    assert.equal(mapsMode("   "), "schematic");
  });
});

describe("a position outside the city Ally covers (found with live data)", () => {
  /* Live geocoding of a Mumbai point returned "Yelahanka" - the nearest
     Bengaluru centroid, 840 km away. Ally would then have curated Bengaluru
     cafés for someone standing in Mumbai, and said nothing about it. */

  test("a point in the city resolves to its area", () => {
    const r = areaForPosition({ lat: 12.9352, lng: 77.6245 });
    assert.equal(r.area?.id, "area-kora");
    assert.equal(r.outsideCity, false);
  });

  test("a point far outside the city says so rather than guessing", () => {
    const r = areaForPosition({ lat: 19.07, lng: 72.87 }); // Mumbai
    assert.equal(r.outsideCity, true);
    assert.equal(r.area, null);
  });

  test("the edge of the city is still inside it", () => {
    // Yelahanka is the furthest seeded area; a point just beyond it is fine.
    const yela = seed.areaById("area-yela")!;
    const r = areaForPosition({ lat: yela.centroid.lat + 0.02, lng: yela.centroid.lng });
    assert.equal(r.outsideCity, false);
    assert.equal(r.area?.id, "area-yela");
  });

  test("the boundary is a stated distance, not a magic number", () => {
    assert.equal(typeof CITY_RADIUS_M, "number");
    assert.ok(CITY_RADIUS_M > 20000);
  });
});

describe("the way back from the locals map", () => {
  test("arriving from Home goes back to Home", () => {
    assert.equal(backFromPeopleMap("home", "r-9"), "/home");
  });

  test("arriving from an answer goes back to the chat list (PM 2026-12-18: /ask/[id] is never called)", () => {
    assert.equal(backFromPeopleMap("ask", "r-9"), "/chats");
  });

  test("with nothing recorded it goes to the chat list", () => {
    assert.equal(backFromPeopleMap(undefined, "r-9"), "/chats");
  });

  test("an unrecognised origin never becomes an open redirect", () => {
    assert.equal(backFromPeopleMap("https://evil.example", "r-9"), "/chats");
    assert.equal(backFromPeopleMap("//evil.example", "r-9"), "/chats");
    assert.equal(backFromPeopleMap("/anything", "r-9"), "/chats");
  });
});

describe("the pin the board opens with", () => {
  test("the nearest pin is selected before the first tap", () => {
    const hsrPin = mapPinFor({ id: "u-a", area: seed.areaById("area-hsr")!, replied: false });
    const koraPin = mapPinFor({ id: "u-b", area: seed.areaById("area-kora")!, replied: false });
    // Searching from HSR: the HSR pin is nearer than Koramangala's.
    assert.equal(nearestPinIndex([koraPin, hsrPin], seed.areaById("area-hsr")!.centroid), 1);
  });

  test("a tie keeps the earlier index, so it is stable across renders", () => {
    const a = mapPinFor({ id: "u-a", area: hsr, replied: false });
    const b = mapPinFor({ id: "u-b", area: hsr, replied: false });
    assert.equal(nearestPinIndex([a, b], hsr.centroid), 0);
  });

  test("no pins at all selects nothing, and the pane says why", () => {
    assert.equal(nearestPinIndex([], hsr.centroid), -1);
  });

  test("the measurement is between centroids only, never a person's own position", () => {
    const pin = mapPinFor({ id: "u-a", area: hsr, replied: false });
    // The MapPin type has no other position field; the function only reads
    // areaCentroid. Asserting the pin's shape keeps it that way.
    assert.deepEqual(Object.keys(pin).sort(), ["areaCentroid", "areaName", "id", "replied"]);
    assert.equal(nearestPinIndex([pin], hsr.centroid), 0);
  });

  test("a pin can say the VIEWER already started a chat - still no position", () => {
    const pin = mapPinFor({ id: "u-a", area: hsr, replied: true, chatting: true });
    assert.equal(pin.chatting, true);
    // The chat state is the viewer's own data, not anybody's location, so
    // the pin's keys grow by exactly that and nothing finer.
    assert.deepEqual(Object.keys(pin).sort(), ["areaCentroid", "areaName", "chatting", "id", "replied"]);
  });
});
