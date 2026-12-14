import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as cities from "../../src/frontend/lib/cities.ts";

/* PM report 2026-12-14, verbatim: "FIX THE BUG --> AREAS OF BANGALORE
   ARE DISPLAYED FOR URI. REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR
   LOCATION / AREA/ CITY".

   Uri is a town in Jammu and Kashmir. Its area dropdown offered BTM
   Layout, Banashankari and Byatarayanapura - Bengaluru's committed
   baseline, 298 areas, alphabetically.

   The cause was not the area data. getAreas() awaited the network for
   up to 25 seconds and every line after the await re-read activeCityId,
   which is process-wide mutable state. Any request landing in that
   window moved the city out from under the call in flight - the area
   route's own finally, restoring its borrowed city, was enough - and on
   a cold start the process default was Bengaluru.

   The test interleaves exactly that and fails hard against the old
   code. */

test("a call in flight keeps its own city when the process drifts", async () => {
  areas.setActiveCity("city-blr");
  await areas.getAreas();
  const uri = cities.registerLiveCity({
    name: "Uri", state: "Jammu and Kashmir", lat: 34.08, lng: 74.05,
  });

  const pending = areas.getAreas(uri.id);
  /* The drift, mid-await. This is what used to win. */
  areas.setActiveCity("city-blr");
  const served = await pending;

  const blr = new Set(areas.committedBaseline("city-blr").map((a) => a.name));
  const leaked = served.filter((a) => blr.has(a.name)).map((a) => a.name);
  assert.deepEqual(leaked, [], `Bengaluru's areas were served for Uri: ${leaked.slice(0, 5).join(", ")}`);
  assert.ok(served.every((a) => a.cityId === uri.id), "every area served must belong to the city asked for");
});

test("an unknown city becomes NO city, never Bengaluru", () => {
  areas.setActiveCity("city-nobody-has-heard-of");
  assert.equal(areas.activeCityIsKnown(), false);
  assert.notEqual(areas.activeCity(), "city-blr", "an unknown city must not resolve to Bengaluru");
  assert.deepEqual(areas.areasSnapshot(), [], "and it is served no areas at all");
});

test("the area route never mutates the process-wide city", () => {
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/api/areas/route.ts"), "utf8",
  );
  const bare = route.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/setActiveCity/.test(bare), "the route must pass the city as an argument, not set a global");
  assert.ok(!/areasSnapshot/.test(bare), "the route must use the list returned for the city it asked about");
  assert.ok(/getAreas\(cityId\)/.test(bare), "the city is named explicitly");
});

test("no hand-written Bengaluru area seed reaches any city's list", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/areas.ts"), "utf8");
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/continuityAreas/.test(bare), "the seeded Bengaluru areas must not be merged into any list");
  assert.ok(!/activeCityId = CITY_ID/.test(bare), "there is no default city");
  /* The committed baseline is real OpenStreetMap data per city and stays. */
  assert.ok(/committedBaseline/.test(bare), "the real per-city baseline is not what was removed");
});
