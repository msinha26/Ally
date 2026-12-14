import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as cities from "../../src/frontend/lib/cities.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { baselineStateCities } from "../../src/frontend/lib/stateCities.ts";
import { metresBetween } from "../../src/frontend/lib/rules.ts";

/* PM 2026-12-14, on an onboarding screen reading "No areas found for
   Peren yet": "fix why no areas could be found."

   The areas were findable all along. The bundled baseline puts Peren,
   Nagaland at 25.55, 93.08 - sixty-six kilometres from the town, which
   is at 25.538, 93.733 - so the search ran on a bounding box around the
   wrong place. And because the baseline HAD a coordinate, the city was
   never geocoded to check: the geocode step only ran for a city whose
   coordinate was missing. With the real position the same search finds
   Peren New and Peren Old. */

const ROUTE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/api/areas/route.ts"), "utf8",
);

test("THE DATUM: the bundled coordinate for Peren really is far from the town", () => {
  const peren = baselineStateCities("Nagaland").find((c) => c.name === "Peren");
  assert.ok(peren, "Peren is in the Nagaland baseline");
  assert.ok(peren!.lat !== null, "and it carries a coordinate, which is why it was never checked");
  const km = metresBetween(
    { lat: peren!.lat!, lng: peren!.lng! },
    { lat: 25.5379976, lng: 93.7329664 },
  ) / 1000;
  assert.ok(km > 50, `the baseline datum should be far out; it is ${Math.round(km)} km`);
});

test("an empty answer from a BASELINE position is looked at again", () => {
  const bare = ROUTE.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /let fromGeocoder = false;/);
  assert.match(bare, /if \(list\.length > 0 \|\| fromGeocoder\) return json\(list\);/,
    "a city placed BY THE MAP that has no areas really has none - do not pay twice");
  assert.match(bare, /relocateLiveCity/);
  assert.match(bare, /forgetCityAreas/,
    "the cached list was found around the old place and must not be reused");
});

test("a city is relocated, not re-registered - registerLiveCity keeps the first position", () => {
  cities.resetLiveCitiesForTests();
  const first = cities.registerLiveCity({ name: "Testville", state: "Nagaland", lat: 25.55, lng: 93.08 });
  const again = cities.registerLiveCity({ name: "Testville", state: "Nagaland", lat: 25.54, lng: 93.73 });
  assert.equal(again.bbox.west, first.bbox.west, "registering again must NOT move a placed city");

  const moved = cities.relocateLiveCity({ name: "Testville", state: "Nagaland", lat: 25.54, lng: 93.73 });
  assert.equal(moved.id, first.id, "the same city, at a better position");
  assert.ok(Math.abs(moved.bbox.west - (93.73 - 0.25)) < 1e-9, "the box moved with it");
  cities.resetLiveCitiesForTests();
});

test("relocating a city Ally has never seen simply registers it", () => {
  cities.resetLiveCitiesForTests();
  const c = cities.relocateLiveCity({ name: "Newtown", state: "Nagaland", lat: 25.5, lng: 93.7 });
  assert.ok(c.id.startsWith("city-live-"));
  cities.resetLiveCitiesForTests();
});

test("forgetting a city's areas clears only that city", async () => {
  areas.resetAreasForTests("city-blr");
  areas.setAreaFetcherForTests(async () => [
    { osmId: 1, name: "Somewhere Real", lat: 12.93, lng: 77.62 },
  ]);
  await areas.getAreas("city-blr");
  assert.ok(areas.areasSnapshot("city-blr").length > 0);
  areas.forgetCityAreas("city-blr");
  assert.equal(areas.areasSnapshot("city-blr").length, 0, "the stale list is gone");
  areas.setAreaFetcherForTests(null);
});

test("the dev log names the city actually being fetched", () => {
  /* After the city became an argument, three warnings still printed the
     PROCESS-WIDE active city - which is empty for a fetch made by id, so
     the log read "Google fallback for :" while diagnosing Peren. */
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/areas.ts"), "utf8");
  assert.ok(!/\$\{activeCityId\}/.test(src),
    "a log that names the wrong city is worse than no log");
});
