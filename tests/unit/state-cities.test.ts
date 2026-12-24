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
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
    /* CHANGED 2026-12-07: the bundled baseline answers the FIRST read, with
       no fetch at all, so the dropdown never waits on the network (PM: the
       screen stuck on "Loading Goa's cities…"). The live source is fetched
       on the next read and wins from then on. */
    const first = await stateCities.getStateCities("West Bengal");
    assert.equal(calls, 0, "the first read costs no fetch - it is the bundled list");
    assert.ok(first.length > 1, "and it is a real list, not a one-city stub");
    /* A minute on, the bundled list's freshness expires and the live source
       gets the next word - once, then the warm cache serves it. */
    const realNow = Date.now;
    const at = Date.now();
    Date.now = () => at + 61_000;
    try {
      const second = await stateCities.getStateCities("West Bengal");
      assert.equal(calls, 1, "the live source is fetched once");
      assert.equal(second[0].name, "Durgapur");
      await stateCities.getStateCities("West Bengal");
      assert.equal(calls, 1, "and the warm cache serves it after that");
    } finally {
      Date.now = realNow;
    }
  });

  test("a failing source answers the state's bundled baseline, never a one-city stub", async () => {
    /* PM report 2026-12-04, verbatim: "Pls show all the cities for the
       selected state" (screenshot "Screenshot 2026-12-04 at 5.50.50 PM":
       Karnataka offered exactly one city when every live source failed).
       Now the total failure serves the bundled baseline - every city it
       holds for the state, with positions, so a pick still registers. */
    stateCities.setStateCitiesFetcherForTests(async () => {
      throw new Error("every mirror is down");
    });
    const list = await stateCities.getStateCities("Assam");
    assert.ok(list.length > 5, "the baseline answers with a real list");
    assert.ok(list.some((c) => c.name === "Guwahati"));
    /* CHANGED 2026-12-07. The baseline now comes from the LGD import, which
       carries no coordinates, so a position is no longer guaranteed on every
       row - only on the 551 kept from the hand-written baseline it replaced.
       What still matters, and is asserted here: a row that HAS a position has
       a usable one, and the list is real. The city the person picks is
       geocoded on demand (stateCities.geocodeCity). */
    for (const c of list) {
      if (c.lat !== null) assert.equal(typeof c.lat, "number");
      if (c.lng !== null) assert.equal(typeof c.lng, "number");
    }
  });

  test("a live answer still beats the baseline, and the cache serves it again", async () => {
    let calls = 0;
    stateCities.setStateCitiesFetcherForTests(async () => {
      calls++;
      return [{ name: "Dibrugarh", lat: 27.47, lng: 94.91, population: 154000 }];
    });
    /* CHANGED 2026-12-09 (PM: "FIX IT: All cities must be displayed in
       dropdown"): the live answer is MERGED with the baseline, so the live
       list still leads (its rows carry real positions) but every baseline
       city stays on the dropdown. The baseline is a floor, never a
       ceiling - and never a wall either. */
    const first = await stateCities.getStateCities("Assam");
    assert.equal(calls, 0, "the bundled list answered, with no fetch");
    assert.ok(first.length > 1, "and it is a real list");
    const realNow = Date.now;
    const at = Date.now();
    Date.now = () => at + 61_000;
    try {
      const second = await stateCities.getStateCities("Assam");
      assert.equal(second[0].name, "Dibrugarh", "the live list leads once it answers");
      assert.ok(
        second.some((c) => c.name === "Guwahati"),
        "and the baseline's cities are all still on the dropdown",
      );
      assert.equal(
        second.filter((c) => stateNameKeyIs(c.name, "Dibrugarh")).length,
        1,
        "a live duplicate of a baseline name is merged, never doubled",
      );
      const dibrugarh = second.find((c) => stateNameKeyIs(c.name, "Dibrugarh"));
      assert.equal(dibrugarh?.lat, 27.47, "the live row wins the collision, keeping its position");
      const third = await stateCities.getStateCities("Assam");
      assert.equal(third[0].name, "Dibrugarh", "and the warm cache serves it again");
    } finally {
      Date.now = realNow;
    }
  });

  /* Normalised-name equality without importing the helper (tests keep to
     the public surface; the merge itself is what is pinned). */
  function stateNameKeyIs(a: string, b: string): boolean {
    return a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();
  }

  test("the baseline is served for one minute only, so the live source is retried", async () => {
    let down = true;
    stateCities.setStateCitiesFetcherForTests(async () =>
      down ? null : [{ name: "Tezpur", lat: 26.63, lng: 92.80, population: 102000 }],
    );
    const degraded = await stateCities.getStateCities("Assam");
    assert.ok(degraded.length > 5, "the baseline fills the failure");
    down = false;
    /* A minute later the baseline's freshness has expired (the cache keeps
       time with Date.now), and the live source gets the next word. */
    const realNow = Date.now;
    const at = Date.now();
    Date.now = () => at + 61_000;
    try {
      const recovered = await stateCities.getStateCities("Assam");
      assert.ok(
        recovered.some((c) => c.name === "Tezpur"),
        "the next read retries the live source and the live city is on the list",
      );
      /* CHANGED 2026-12-09 (PM: "FIX IT: All cities must be displayed in
         dropdown"): the recovered answer is merged with the baseline, so it
         is never ONLY Tezpur - the whole baseline list stays too. */
      assert.ok(recovered.length > 5, "and the baseline's cities all remain");
    } finally {
      Date.now = realNow;
    }
  });

  test("the PM's own case: a thin live answer never hides the baseline (2026-12-09)", async () => {
    /* PM 2026-12-09, verbatim: "FIX IT: All cities must be displayed in
       dropdown" (screenshot: the moved_from city dropdown on Manipur,
       offering only the few nodes OSM tags place=city/town while the
       baseline holds 32). A live source that undercounts must never
       shorten the dropdown. */
    stateCities.setStateCitiesFetcherForTests(async () => [
      { name: "Imphal", lat: 24.82, lng: 93.94, population: 268000 },
    ]);
    const base = stateCities.baselineStateCities("Manipur");
    assert.ok(base.length >= 30, "the fixture holds Manipur's real list");
    const first = await stateCities.getStateCities("Manipur");
    assert.ok(first.length > 1, "the first read is the bundled list, no fetch");
    const realNow = Date.now;
    const at = Date.now();
    Date.now = () => at + 61_000;
    try {
      const merged = await stateCities.getStateCities("Manipur");
      assert.equal(merged[0].name, "Imphal", "the live row leads, with its position");
      assert.equal(merged[0].lat, 24.82);
      for (const c of base) {
        assert.ok(
          merged.some((m) => stateNameKeyIs(m.name, c.name)),
          `every baseline city stays on the dropdown: ${c.name}`,
        );
      }
      assert.equal(
        merged.filter((m) => stateNameKeyIs(m.name, "Imphal")).length,
        1,
        "Imphal appears once - the live row wins the collision",
      );
      const names = stateCities.mergeStateCities("Manipur", merged);
      for (const c of base) {
        assert.ok(names.includes(c.name), `the dropdown offers it: ${c.name}`);
      }
    } finally {
      Date.now = realNow;
    }
  });
});

describe("the bundled state baseline (the floor that is always there)", () => {
  test("every state the dropdown can name has cities, all inside India", async () => {
    for (const st of cities.ALL_STATES) {
      const base = stateCities.baselineStateCities(st);
      assert.ok(base.length > 0, `${st} must never fall back to an empty list`);
      for (const c of base) {
        assert.ok(c.name.length > 1, "a city has a name");
        /* A position is optional since the LGD import (see above). When one
           IS carried it must still be inside India - a bad coordinate builds
           a bounding box somewhere it should not be. */
        if (c.lat !== null && c.lng !== null) {
          assert.ok(c.lat >= 6 && c.lat <= 36, `${c.name} sits inside India`);
          assert.ok(c.lng >= 68 && c.lng <= 97.5, `${c.name} sits inside India`);
        }
      }
    }
  });

  test("the PM's own case: Karnataka offline shows more than Bengaluru", async () => {
    stateCities.setStateCitiesFetcherForTests(async () => null);
    const merged = stateCities.mergeStateCities(
      "Karnataka",
      await stateCities.getStateCities("Karnataka"),
    );
    assert.equal(merged[0], "Bengaluru", "the registry's checked city stays first");
    assert.ok(merged.includes("Mysuru"), "Mysuru is on the list");
    assert.ok(merged.includes("Mangaluru"), "Mangaluru is on the list");
    /* "Hubballi-Dharwad" since the LGD import: that is the twin-city
       municipal corporation's own name, and it is what the official
       directory calls it. Still findable - a person typing "Hubballi"
       matches it - so the name is kept as the source gives it rather than
       split into two places that do not administratively exist. */
    assert.ok(merged.includes("Hubballi-Dharwad"), "Hubballi-Dharwad is on the list");
  });

  test("a baseline city picked offline registers like a live city", async () => {
    /* The whole point of carrying positions: with every source down, a
       person can still pick Mysuru and everything downstream works. */
    stateCities.setStateCitiesFetcherForTests(async () => null);
    await stateCities.getStateCities("Karnataka");
    asSomebody();
    const before = store.currentUser().cityId;
    store.applyOnboardingAnswers({ city: "Mysuru" } as never, "");
    const after = store.currentUser().cityId;
    assert.match(after, /^city-live-mysuru$/);
    assert.notEqual(after, before);
    assert.ok(cities.cityById(after)!.bbox.north > 12.30, "the registered box holds the city");
  });

  test("the baseline dedupes against the registry through the same merge", () => {
    const base = stateCities.baselineStateCities("Karnataka");
    const merged = stateCities.mergeStateCities("Karnataka", base);
    assert.equal(merged.filter((c) => c.toLowerCase() === "bengaluru").length, 1);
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
    /* Twice: the first read is the bundled list, the second fetches live.
       Siliguri's position comes from the live answer. */
    await stateCities.getStateCities("West Bengal");
    const realNow = Date.now;
    const at = Date.now();
    Date.now = () => at + 61_000;
    try { await stateCities.getStateCities("West Bengal"); } finally { Date.now = realNow; }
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

describe("the bundled baseline by name, and a keyless geocode (PM 2026-12-15, Along)", () => {
  test("baselineCoordsFor finds a bundled city whatever cache is warm", () => {
    /* Along, Arunachal Pradesh is in the LGD baseline with NO position. */
    const hit = stateCities.baselineCoordsFor("along");
    assert.ok(hit, "Along must resolve from the bundled baseline alone");
    assert.equal(hit!.name, "Along");
    assert.equal(hit!.state, "Arunachal Pradesh");
    assert.equal(hit!.lat, null);
    assert.equal(hit!.lng, null);
    /* A name nothing knows is null, never coerced. */
    assert.equal(stateCities.baselineCoordsFor("Narnia"), null);
    /* liveCoordsFor itself is unchanged: a cold cache honestly knows nothing. */
    assert.equal(stateCities.liveCoordsFor("Along"), null);
  });

  test("geocodeCity answers WITHOUT any Google key, via Nominatim", async () => {
    const { setNominatimFetcherForTests } = await import("../../src/frontend/lib/nominatim.ts");
    const hadKey = process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    setNominatimFetcherForTests(async (q) => {
      assert.ok(q.includes("Along") && q.includes("Arunachal Pradesh"));
      return { lat: 28.13, lng: 95.11, displayName: "Along, Arunachal Pradesh, India" };
    });
    try {
      const at = await stateCities.geocodeCity("Along", "Arunachal Pradesh");
      assert.deepEqual(at, { lat: 28.13, lng: 95.11 });
    } finally {
      setNominatimFetcherForTests(null);
      if (hadKey !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = hadKey;
    }
  });

  test("geocodeCity is null when even Nominatim cannot place the name", async () => {
    const { setNominatimFetcherForTests } = await import("../../src/frontend/lib/nominatim.ts");
    const hadKey = process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    setNominatimFetcherForTests(async () => null);
    try {
      assert.equal(await stateCities.geocodeCity("Narnia", "Nowhere"), null);
    } finally {
      setNominatimFetcherForTests(null);
      if (hadKey !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = hadKey;
    }
  });
});

describe("PM 2026-12-24: the city dropdown never degrades to one city in production", () => {
  test("the picker's floor on a failed /api/cities is the bundled baseline, not the registry shortlist", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    const picker = PAGE.slice(PAGE.indexOf("function StateCityPicker"), PAGE.indexOf("/* The guided answer box"));
    assert.match(picker, /const bundledHere = activeState \? citiesInState\(activeState\) : \[\]/,
      "the bundled LGD list (registry + baseline) is the floor");
    assert.match(picker, /const citiesHere = liveCities !== null && liveCities\.length > 0 \? liveCities : bundledHere/,
      "a failed or empty live answer falls to the bundled list, never to registryHere alone");
    assert.ok(!/liveCities : registryHere/.test(picker), "the old registry-only floor is gone");
  });

  test("the route answers the bundled baseline when the live chain or the request throws", () => {
    const ROUTE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "cities", "route.ts"), "utf8");
    assert.match(ROUTE, /try \{\s*\n\s*const live = await stateCities\.getStateCities\(state\);/);
    assert.match(ROUTE, /catch \(e\) \{[\s\S]*?const base = stateCities\.baselineStateCities\(state\);[\s\S]*?mergeStateCities\(state, base\)/,
      "any error still returns the state's full bundled list, never a 500 or []");
  });

  test("the bundled baseline really carries Karnataka's full list (336 cities, not one)", () => {
    assert.ok(stateCities.baselineStateCities("Karnataka").length > 300,
      "Karnataka's bundled list is the floor that fixes the production dropdown");
  });
});

describe("PM 2026-12-24: the destination-city dropdown has no typed fallback", () => {
  test("StateCityPicker renders no 'Or type your city' input", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
    const picker = PAGE.slice(PAGE.indexOf("function StateCityPicker"), PAGE.indexOf("/* The guided answer box"))
      .replace(/\/\*[\s\S]*?\*\//g, ""); /* comments may name the removed box */
    assert.ok(!/Or type your city/.test(picker), "the typed-city box is gone - the dropdown is always populated");
    assert.ok(!/liveFailed/.test(picker), "the liveFailed escape hatch is gone with it");
  });
});

describe("PM 2026-12-24: Delhi dropdown lists the ministry's eight cities", () => {
  test("the Delhi baseline is overridden with the 8 cities of Delhi", async () => {
    const sc = await import("../../src/frontend/lib/stateCities.ts");
    const list = sc.mergeBaselineInto("Delhi", []).map((c) => c.name);
    assert.deepEqual(list, [
      "Qila Rai Pithora", "Siri", "Tughlaqabad", "Jahanpanah",
      "Firozabad", "Purana Qila", "Shahjahanabad", "New Delhi",
    ]);
  });

  test("picking one of them resolves a row (null coords, geocoded on demand)", async () => {
    const sc = await import("../../src/frontend/lib/stateCities.ts");
    const hit = sc.baselineCoordsFor("Siri", "Delhi");
    assert.ok(hit && hit.name === "Siri" && hit.lat === null && hit.lng === null);
  });

  test("other states are untouched by the override", async () => {
    const sc = await import("../../src/frontend/lib/stateCities.ts");
    const goa = sc.mergeBaselineInto("Goa", []).map((c) => c.name);
    assert.ok(!goa.includes("Siri") && !goa.includes("Shahjahanabad"));
    assert.ok(goa.includes("Margao"), "Goa still has its own cities");
  });
});
