/* The state's LIVE city list (PM rule 2026-12-04: "When a state is
 * selected, all the cities in the state must be displayed").
 *
 * The old cascade offered only the registry's cities for the state, so
 * West Bengal showed exactly Kolkata. The new chain: GET /api/cities
 * fetches the state's cities live (OSM first, Google second) and merges
 * the registry's names in first; a city the registry never held is
 * registered at its real position on onboarding confirm, so everything
 * downstream (areas, map, travel) works as for a registry city.
 *
 * Run: node --test tests/unit/state-cities.test.ts
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as stateCities from "../../src/frontend/lib/stateCities.ts";
import * as cities from "../../src/frontend/lib/cities.ts";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

beforeEach(() => {
  stateCities.resetStateCitiesForTests();
  cities.resetLiveCitiesForTests();
  store.resetStore();
});

/** A confirmed account, the way the app establishes a person. */
function asSomebody(): void {
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

describe("the merged state city list", () => {
  test("registry cities come first, then every live city, biggest first", () => {
    /* West Bengal's registry city is Kolkata; the live source knows more. */
    const merged = stateCities.mergeStateCities("West Bengal", [
      { name: "Asansol", lat: 23.68, lng: 86.98, population: 564000 },
      { name: "Howrah", lat: 22.59, lng: 88.31, population: 1077000 },
      { name: "Siliguri", lat: 26.72, lng: 88.43, population: 513000 },
    ]);
    assert.equal(merged[0], "Kolkata", "the registry's checked city stays first");
    assert.deepEqual(merged.slice(1), ["Howrah", "Asansol", "Siliguri"], "live cities follow, population descending");
  });

  test("a live duplicate of a registry name is dropped, never doubled", () => {
    const merged = stateCities.mergeStateCities("Maharashtra", [
      { name: "mumbai ", lat: 19.0, lng: 72.8, population: 12000000 },
      { name: "Nashik", lat: 19.99, lng: 73.79, population: 1486000 },
    ]);
    assert.equal(merged.filter((c) => c.toLowerCase() === "mumbai").length, 1);
    assert.ok(merged.includes("Nashik"));
  });

  test("a city with no population tag is still displayed - all means all", () => {
    const merged = stateCities.mergeStateCities("Sikkim", [
      { name: "Gangtok", lat: 27.33, lng: 88.62, population: null },
    ]);
    assert.deepEqual(merged, ["Gangtok"]);
  });

  test("a failed live fetch is the registry's shortlist, never an empty dropdown", () => {
    const merged = stateCities.mergeStateCities("West Bengal", []);
    assert.deepEqual(merged, ["Kolkata"]);
  });
});

describe("the live state fetch", () => {
  test("one fetch per state while the cache is warm, and the list is served", async () => {
    let calls = 0;
    stateCities.setStateCitiesFetcherForTests(async (state) => {
      calls++;
      assert.equal(state, "west bengal");
      return [{ name: "Durgapur", lat: 23.52, lng: 87.31, population: 566000 }];
    });
    const first = await stateCities.getStateCities("West Bengal");
    const second = await stateCities.getStateCities("West Bengal");
    assert.equal(calls, 1, "the second read is served from the cache");
    assert.equal(first.length, 1);
    assert.equal(second[0].name, "Durgapur");
  });

  test("a failing source answers an honest empty list, not an error", async () => {
    stateCities.setStateCitiesFetcherForTests(async () => {
      throw new Error("every mirror is down");
    });
    const list = await stateCities.getStateCities("Assam");
    assert.deepEqual(list, []);
  });
});

describe("the Wikidata source (the always-there enumeration)", () => {
  test("the state's item id comes from the search answer, never a guess", () => {
    assert.equal(
      stateCities.wikidataStateQidFromSearch({
        search: [{ id: "Q1356", label: "West Bengal" }, { id: "Q37045" }],
      }),
      "Q1356",
    );
    /* A hit that is not a Q-id is not a state: null, and the next source answers. */
    assert.equal(stateCities.wikidataStateQidFromSearch({ search: [{ id: "x" }] }), null);
    assert.equal(stateCities.wikidataStateQidFromSearch({}), null);
  });

  test("every SPARQL row becomes a city, with Point(lng lat) read correctly", () => {
    const rows = stateCities.wikidataRowsToCities({
      results: {
        bindings: [
          { cityLabel: { value: "Howrah" }, coord: { value: "Point(88.3311 22.5867)" }, pop: { value: "1077107" } },
          { cityLabel: { value: "Siliguri" }, coord: { value: "Point(88.4285 26.7271)" } },
          /* A malformed coordinate is skipped, never coerced. */
          { cityLabel: { value: "Broken" }, coord: { value: "not a point" } },
        ],
      },
    });
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], { name: "Howrah", lat: 22.5867, lng: 88.3311, population: 1077107 });
    assert.deepEqual(rows[1], { name: "Siliguri", lat: 26.7271, lng: 88.4285, population: null });
  });
});

describe("a live city the registry never held", () => {
  test("its position is found in the warm cache, with its state", async () => {
    stateCities.setStateCitiesFetcherForTests(async () => [
      { name: "Siliguri", lat: 26.72, lng: 88.43, population: 513000 },
    ]);
    await stateCities.getStateCities("West Bengal");
    const hit = stateCities.liveCoordsFor("siliguri ");
    assert.ok(hit);
    assert.equal(hit!.state, "West Bengal");
    assert.equal(hit!.lat, 26.72);
  });

  test("a cold cache honestly knows nothing", () => {
    assert.equal(stateCities.liveCoordsFor("Siliguri"), null);
  });

  test("registering it makes it a city like any other", () => {
    const c = cities.registerLiveCity({ name: "Siliguri", state: "West Bengal", lat: 26.72, lng: 88.43 });
    assert.equal(c.id, "city-live-siliguri");
    assert.equal(c.live, true);
    /* The generous box the area fetch needs: the city's own position is
       inside it, and a suburb is never cut in half. */
    assert.ok(c.bbox.south < 26.72 && c.bbox.north > 26.72);
    assert.ok(c.bbox.west < 88.43 && c.bbox.east > 88.43);
    assert.equal(cities.cityByName("Siliguri")!.id, "city-live-siliguri", "name lookup finds it");
    assert.equal(cities.cityById("city-live-siliguri")!.state, "West Bengal");
    assert.equal(cities.stateOfCity("Siliguri"), "West Bengal");
    /* Idempotent: the same name is the same city, so ids join. */
    assert.equal(cities.registerLiveCity({ name: "siliguri", state: "West Bengal", lat: 0, lng: 0 }).id, c.id);
  });

  test("onboarding with a live city names it as the person's city", async () => {
    /* The app warms the state's cache when the person picks the state
       (GET /api/cities); the confirm then registers the chosen city. */
    stateCities.setStateCitiesFetcherForTests(async () => [
      { name: "Siliguri", lat: 26.72, lng: 88.43, population: 513000 },
    ]);
    await stateCities.getStateCities("West Bengal");
    asSomebody();
    const before = store.currentUser().cityId;
    store.applyOnboardingAnswers({ city: "Siliguri" } as never, "");
    const after = store.currentUser().cityId;
    assert.notEqual(after, before);
    assert.match(after, /^city-live-siliguri$/);
    assert.ok(cities.cityById(after)!.bbox.north > 26.72);
  });

  test("a city neither the registry nor the warm cache knows is ignored, never coerced", async () => {
    stateCities.setStateCitiesFetcherForTests(async () => [
      { name: "Siliguri", lat: 26.72, lng: 88.43, population: 513000 },
    ]);
    await stateCities.getStateCities("West Bengal");
    asSomebody();
    const before = store.currentUser().cityId;
    store.applyOnboardingAnswers({ city: "Nowhereville" } as never, "");
    assert.equal(store.currentUser().cityId, before);
    assert.equal(cities.cityByName("Nowhereville"), undefined);
  });
});
