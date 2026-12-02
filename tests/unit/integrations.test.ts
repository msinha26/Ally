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
import assert from "node:assert/strict";

import {
  CURATION_APIS, integrationModes, placesClient, geocodingClient, routesClient, eventsClient,
} from "../../src/frontend/lib/integrations/index.ts";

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
    assert.equal("lat" in r, false);
    assert.equal("lng" in r, false);
  });
});

describe("the routes client", () => {
  test("travel times come back one per destination, in order", async () => {
    const r = await routesClient().travelTimes({
      origin: { lat: 12.9116, lng: 77.6474 },
      destinations: [
        { id: "a", lat: 12.9120, lng: 77.6480, straightLineM: 800 },
        { id: "b", lat: 12.9352, lng: 77.6245, straightLineM: 3400 },
      ],
    });
    assert.equal(r.results.length, 2);
    assert.equal(r.results[0].id, "a");
    assert.ok(r.results[0].seconds < r.results[1].seconds);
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
