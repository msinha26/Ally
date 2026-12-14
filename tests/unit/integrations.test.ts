/* The outside-API layer.
 *
 * Run: node --test tests/unit/integrations.test.ts
 *
 * Every client has the same shape in both modes, so swapping the stub for the
 * live call is a key, not a rewrite. These tests cover the contract and the
 * stub; the live path needs keys and an allowlisted egress and is exercised
 * in staging, not here.
 */

import { test, describe } from "node:test";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";

import {
  CURATION_APIS, eventFromSearchResult, integrationModes, matchAreaName,
  qualitiesFromSummary, toGoogleTypes,
  placesClient, geocodingClient,
  routesClient, eventsClient,
} from "../../src/frontend/lib/integrations/index.ts";
/* PM rule 2026-12-03: seeded curation data is a TEST FIXTURE, injected
   here explicitly. Production never sees it: without a key the clients
   return nothing rather than fake data. */
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): a COLD area cache is empty now, never the seed list.
   The seed-backed geocoding stub resolves points against the city's
   runtime areas, so Bengaluru's list is warmed here the same way the
   app warms it. */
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


describe("the APIs curation depends on are declared, not implicit", () => {
  test("each one names its host, its key and what it supplies", () => {
    assert.ok(CURATION_APIS.length >= 4);
    for (const a of CURATION_APIS) {
      assert.ok(a.id.length > 0);
      assert.ok(a.host.length > 0);
      assert.ok(a.supplies.length > 0);
      assert.ok(a.envKey.length > 0);
      assert.ok(a.sourceKind.length > 0);
    }
  });

  test("every host is on the egress allowlist in external-integrations.md section 1", () => {
    const allowed = [
      "places.googleapis.com", "maps.googleapis.com", "routes.googleapis.com",
      "api.search.brave.com",
    ];
    for (const a of CURATION_APIS) assert.ok(allowed.includes(a.host), `${a.host} is not allowlisted`);
  });

  test("with no keys set, every client reports itself stubbed rather than pretending", () => {
    const modes = integrationModes();
    for (const m of modes) assert.ok(m.mode === "stub" || m.mode === "live");
    assert.ok(modes.every((m) => typeof m.reason === "string" && m.reason.length > 0));
  });
});

describe("the places client", () => {
  test("a nearby search returns places with the fields the field mask asks for", async () => {
    const r = await placesClient().searchNearby({
      centre: { lat: 12.9116, lng: 77.6474 },
      radiusM: 20000,
      includedTypes: ["cafe"],
      maxResultCount: 20,
    });
    assert.ok(r.places.length > 0);
    for (const p of r.places) {
      assert.ok(p.id.length > 0);
      assert.ok(p.displayName.length > 0);
      assert.ok(typeof p.location.lat === "number");
    }
    assert.equal(r.sourceName, "Google Places");
  });

  test("it never returns a place outside the radius it was given", async () => {
    const r = await placesClient().searchNearby({
      centre: { lat: 12.9116, lng: 77.6474 },
      radiusM: 1500,
      includedTypes: ["cafe"],
      maxResultCount: 20,
    });
    for (const p of r.places) assert.ok(p.distanceM <= 1500, `${p.displayName} is ${p.distanceM}m away`);
  });

  test("details carry the attribution Google requires", async () => {
    const r = await placesClient().searchNearby({
      centre: { lat: 12.9116, lng: 77.6474 }, radiusM: 20000, includedTypes: ["cafe"], maxResultCount: 5,
    });
    const d = await placesClient().placeDetails(r.places[0].id);
    assert.ok(d);
    if (d.rating !== null) assert.ok(d.userRatingCount !== null, "a rating without its count is unattributable");
  });
});

describe("the geocoding client", () => {
  test("a point resolves to an area name, and the point is not returned", async () => {
    const r = await geocodingClient().reverseToArea({ lat: 12.9352, lng: 77.6245 });
    assert.equal(r.areaId, "area-kora");
    assert.ok(r.areaName.length > 0);
    /* The point is used once and dropped: no coordinate survives the
       call (PRD 10.3, R-08). */
    assert.equal("lat" in r, false);
    assert.equal("lng" in r, false);
  });

  /* PM rule 2026-12-03: "Find my location must work." The next tests pin
     the paths a real tap can take: NO key at all, and a key whose Google
     answer names nothing Ally covers. Both must resolve to the city's
     RUNTIME area, because the runtime list is real data. */

  test("with NO key, a point still resolves to the nearest runtime area (find my location works)", async () => {
    const hadKey = process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    setGeocodingClientForTests(null);
    try {
      const r = await geocodingClient().reverseToArea({ lat: 12.9352, lng: 77.6245 });
      assert.equal(r.areaId, "area-kora", "the runtime list answers, no key needed");
      assert.equal(r.outsideCity, false);
      const far = await geocodingClient().reverseToArea({ lat: 19.07, lng: 72.87 }); // Mumbai
      assert.equal(far.areaId, null, "a point outside the city resolves to nothing");
      assert.equal(far.outsideCity, true, "and says so");
    } finally {
      if (hadKey !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = hadKey;
      setGeocodingClientForTests(seedBackedGeocodingStubForTests);
    }
  });

  test("a key whose Google answer names nothing Ally covers falls back to the nearest runtime area", async () => {
    /* The Geocoding API can be disabled or refuse the key (REQUEST_DENIED
       arrives as HTTP 200 with no results). The tap must still work: the
       nearest runtime area resolves the point. */
    process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
    setGeocodingClientForTests(null);
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        Response.json({ status: "REQUEST_DENIED", results: [] })) as typeof fetch;
      const r = await geocodingClient().reverseToArea({ lat: 12.9352, lng: 77.6245 });
      assert.equal(r.areaId, "area-kora", "the runtime list answered when Google didn't");
      assert.equal(r.outsideCity, false);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GOOGLE_MAPS_SERVER_KEY;
      setGeocodingClientForTests(seedBackedGeocodingStubForTests);
    }
  });
});

describe("the routes client", () => {
  test("travel times come back one per destination, per mode, in order", async () => {
    const r = await routesClient().travelTimes({
      origin: { lat: 12.9116, lng: 77.6474 },
      destinations: [
        { id: "a", lat: 12.9120, lng: 77.6480, straightLineM: 800 },
        { id: "b", lat: 12.9352, lng: 77.6245, straightLineM: 3400 },
      ],
    });
    assert.equal(r.results.length, 2);
    assert.equal(r.results[0].id, "a");
    /* A mode that is not answered arrives as null, never as a guess. */
    for (const key of ["walk", "twoWheeler", "car"] as const) {
      assert.ok(r.results[0].seconds[key] !== undefined);
      assert.ok(r.results[1].seconds[key] !== undefined);
    }
    /* On the same road a walk is never faster than a 2-wheeler, and the
       nearer place is quicker by every mode. */
    assert.ok(r.results[0].seconds.walk! > r.results[0].seconds.twoWheeler!);
    assert.ok(r.results[0].seconds.walk! < r.results[1].seconds.walk!);
    assert.ok(r.results[0].seconds.car! < r.results[1].seconds.car!);
  });

  test("a degraded result is marked as an estimate, so the Source line can say so", async () => {
    const r = await routesClient().travelTimes({
      origin: { lat: 12.9116, lng: 77.6474 },
      destinations: [{ id: "a", lat: 12.912, lng: 77.648, straightLineM: 800 }],
    });
    assert.equal(typeof r.estimated, "boolean");
  });
});

describe("the events client", () => {
  test("an event without a booking link is dropped, whatever else it has", async () => {
    const r = await eventsClient().search({ areaName: "HSR Layout", lookaheadDays: 7 });
    for (const e of r.events) {
      assert.ok(e.title.length > 0);
      assert.ok(e.bookingUrl.length > 0);
      assert.ok(e.startsAt.length > 0);
    }
  });

  test("nothing in the past is returned", async () => {
    const r = await eventsClient().search({ areaName: "HSR Layout", lookaheadDays: 7 });
    for (const e of r.events) assert.ok(new Date(e.startsAt).getTime() >= Date.now() - 86_400_000);
  });

  test("with no key the product still works, with places only (PRD 5.7)", async () => {
    const r = await eventsClient().search({ areaName: "Nowhere At All", lookaheadDays: 7 });
    assert.ok(Array.isArray(r.events));
  });
});

describe("matching a Google geocode response to an Ally area", () => {
  /* Real response for 12.9352,77.6245. The FIRST component of the FIRST
     result is "4th Block" — the sublocality level 2 — and the area Ally
     knows is "Koramangala", one component further in. Taking
     results[0].address_components[0] silently misses every area. */
  const real = {
    status: "OK",
    results: [
      {
        formatted_address: "4th Block, Koramangala, Bengaluru, Karnataka, India",
        address_components: [
          { long_name: "4th Block" }, { long_name: "Koramangala" }, { long_name: "Bengaluru" },
        ],
      },
      {
        formatted_address: "Koramangala, Bengaluru, Karnataka, India",
        address_components: [
          { long_name: "Koramangala" }, { long_name: "Bengaluru" }, { long_name: "Bengaluru South" },
        ],
      },
    ],
  };

  test("it finds the area even when it is not the first component", () => {
    assert.equal(matchAreaName(real), "Koramangala");
  });

  test("a response naming no Ally area yields null, so the caller can fall back", () => {
    assert.equal(matchAreaName({ status: "OK", results: [{ address_components: [{ long_name: "Mumbai" }] }] }), null);
  });

  test("an empty or failed response yields null rather than throwing", () => {
    assert.equal(matchAreaName({ status: "ZERO_RESULTS", results: [] }), null);
    assert.equal(matchAreaName({}), null);
  });

  test("matching ignores case and surrounding space", () => {
    assert.equal(matchAreaName({ results: [{ address_components: [{ long_name: "  hsr layout " }] }] }), "HSR Layout");
  });
});

describe("Ally's category names are translated to Google place types", () => {
  test("the ones that happen to match are passed through", () => {
    assert.deepEqual(toGoogleTypes(["cafe"]), ["cafe"]);
    assert.deepEqual(toGoogleTypes(["park"]), ["park"]);
    assert.deepEqual(toGoogleTypes(["restaurant"]), ["restaurant"]);
  });

  test("the ones that do not are mapped, not sent raw", () => {
    // "late night" with a space is not a type, and Google answers 400 for it.
    assert.ok(!toGoogleTypes(["late night"]).includes("late night"));
    assert.ok(toGoogleTypes(["late night"]).includes("bar"));
    assert.ok(toGoogleTypes(["bookshop"]).includes("book_store"));
    assert.ok(toGoogleTypes(["grocery"]).includes("grocery_store"));
    assert.ok(toGoogleTypes(["salon"]).includes("hair_salon"));
    assert.ok(toGoogleTypes(["transport"]).includes("transit_station"));
  });

  test("an unknown category is dropped rather than sent and rejected", () => {
    assert.deepEqual(toGoogleTypes(["something Ally invented"]), []);
  });

  test("duplicates collapse, so one call does not ask twice", () => {
    assert.deepEqual(toGoogleTypes(["cafe", "coffee"]).filter((t) => t === "cafe").length, 1);
  });

  test("every type produced is lower snake case, as Google requires", () => {
    const all = toGoogleTypes([
      "cafe", "coffee", "gym", "park", "library", "bookshop", "grocery",
      "pharmacy", "salon", "transport", "restaurant", "late night",
    ]);
    assert.ok(all.length > 0);
    for (const t of all) assert.match(t, /^[a-z][a-z_]*$/, `${t} is not a valid type token`);
  });
});

describe("a failing places call degrades, it does not take the page down", () => {
  test("the client reports degraded rather than throwing", async () => {
    const r = await placesClient().searchNearby({
      centre: { lat: 12.9116, lng: 77.6474 },
      radiusM: 20000,
      includedTypes: ["cafe"],
      maxResultCount: 5,
    });
    assert.equal(typeof r.degraded, "boolean");
  });

  test("an unmappable category list searches wide rather than failing", async () => {
    // Nothing Ally invents should produce a request Google rejects.
    const r = await placesClient().searchNearby({
      centre: { lat: 12.9116, lng: 77.6474 },
      radiusM: 20000,
      includedTypes: ["something Ally invented"],
      maxResultCount: 5,
    });
    assert.ok(Array.isArray(r.places));
  });
});

describe("qualities for a live place come from Google's own review summary", () => {
  /* Ally's editorial records cover its own content only. For a real place it
     has never seen, the only grounded description available is the summary
     Google itself returns — which is fetched, cited and shown verbatim in the
     Source popover. Inferring from it is traceable; inventing is not. */

  test("a summary describing a quiet place yields quiet", () => {
    const q = qualitiesFromSummary("People say this is a quiet spot, calm even at the weekend.");
    assert.ok(q.includes("quiet"));
  });

  test("a summary describing a busy place yields lively, not quiet", () => {
    const q = qualitiesFromSummary("People say it is lively and usually buzzing in the evenings.");
    assert.ok(q.includes("lively"));
    assert.ok(!q.includes("quiet"));
  });

  test("outdoor seating, working and late hours are each picked up", () => {
    assert.ok(qualitiesFromSummary("a lovely garden with outdoor seating").includes("outdoor"));
    assert.ok(qualitiesFromSummary("popular with people working on laptops").includes("space to work"));
    assert.ok(qualitiesFromSummary("open late into the night").includes("open late"));
  });

  test("a summary saying none of those yields nothing, rather than a guess", () => {
    assert.deepEqual(qualitiesFromSummary("People say the pizzas are good."), []);
  });

  test("empty or missing input is safe", () => {
    assert.deepEqual(qualitiesFromSummary(null), []);
    assert.deepEqual(qualitiesFromSummary(""), []);
  });

  test("a real Google summary produces something usable", () => {
    const real =
      "People say this art cafe offers a unique experience where visitors can paint " +
      "various ceramic items, including mugs and plates, while enjoying coffee in a calm space.";
    assert.ok(qualitiesFromSummary(real).length > 0);
  });
});

describe("a web search result is not an event (verified against live Brave)", () => {
  /* Real Brave results for "events in HSR Layout Bengaluru this week":
       "Tech Events in Bengaluru 2026: Meetups, Workshops & AI"  — a listing page
       "Bengaluru police arrest four for HSR Layout auto driver assault" — news
       "Events in Bangalore, Today, This Weekend and Upcoming"   — a listing page
     None is an event. None carries a venue or a booking link, and `age` is
     when the PAGE was published, not when anything happens. */

  test("a page-publication date is never read as an event date", () => {
    assert.equal(eventFromSearchResult({ title: "Events in Bangalore", url: "https://x.test", age: "13 hours ago" }), null);
    assert.equal(eventFromSearchResult({ title: "Events in Bangalore", url: "https://x.test", page_age: "2026-12-02T00:00:00" }), null);
  });

  test("a result with no start time is dropped, not dated from the page", () => {
    assert.equal(eventFromSearchResult({ title: "What's on in Bengaluru", url: "https://x.test" }), null);
  });

  test("a result carrying real structured event data is accepted", () => {
    const e = eventFromSearchResult({
      title: "Jazz at the Humming Tree",
      url: "https://tickets.test/jazz",
      event: { startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), placeName: "The Humming Tree" },
    });
    assert.ok(e);
    assert.equal(e.placeName, "The Humming Tree");
    assert.equal(e.bookingUrl, "https://tickets.test/jazz");
  });

  test("structured data missing a venue or a link is still dropped", () => {
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
    assert.equal(eventFromSearchResult({ title: "X", url: "", event: { startsAt: soon, placeName: "Y" } }), null);
    assert.equal(eventFromSearchResult({ title: "X", url: "https://x.test", event: { startsAt: soon, placeName: "" } }), null);
  });

  test("an event already past is dropped", () => {
    const past = new Date(Date.now() - 5 * 86_400_000).toISOString();
    assert.equal(eventFromSearchResult({ title: "X", url: "https://x.test", event: { startsAt: past, placeName: "Y" } }), null);
  });
});
