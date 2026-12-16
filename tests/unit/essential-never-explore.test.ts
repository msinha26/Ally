/* PM 2026-12-16: "Hospitals, clinics, health related stores, mental health
   related centers are essentials - why are they listed under explore?"
   The explore rail widens by taste and niche kinds, so its fetch CAN return
   a health place; the hard filter in buildPicksAsync must then drop it,
   because a place belongs to ONE rail and health is essential. */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
  type PlacesClient,
} from "../../src/frontend/lib/integrations/index.ts";

/* A places client that answers EVERY call with one hospital and one cafe,
   whatever types were asked for - the worst case for rail separation. */
const bothPlaces: PlacesClient = {
  async searchNearby() {
    const mk = (id: string, name: string, cats: string[]) => ({
      id, displayName: name,
      location: { lat: 12.935, lng: 77.62 },
      distanceM: 500, rating: 4.5, userRatingCount: 100, priceLevelMinor: 200,
      openingHours: { 0: ["00:00","23:59"], 1: ["00:00","23:59"], 2: ["00:00","23:59"], 3: ["00:00","23:59"], 4: ["00:00","23:59"], 5: ["00:00","23:59"], 6: ["00:00","23:59"] } as never, reviewSummary: null, qualities: [], categories: cats,
    });
    return {
      places: [
        mk("gp-hosp", "City Hospital", ["hospital"]),
        mk("gp-cafe", "Corner Cafe", ["cafe"]),
        mk("gp-dmart", "DMart – Vijayawada", ["department_store", "shopping_mall"]),
      ],
      sourceName: "test", attributionUrl: "", degraded: false,
    };
  },
};

setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  setPlacesClientForTests(bothPlaces);
  const r = auth.createAccount({ email: "rails@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

describe("a place that IS an essential never appears on the explore rail", () => {
  test("essentials keeps the hospital, explore drops it", async () => {
    const es = await store.essentials();
    assert.ok(es.some((p) => p.name === "City Hospital"), "hospital is an Essentials pick");
    assert.ok(es.some((p) => p.name === "DMart – Vijayawada"), "a grocery chain typed as a mall/department store is an Essentials pick (PM 2026-12-16)");
    const fy = await store.forYou();
    assert.ok(!fy.some((p) => p.name === "City Hospital"), "hospital never rides the explore rail");
    assert.ok(!fy.some((p) => p.name === "DMart – Vijayawada"), "D-Mart never rides the explore rail either");
  });

  test("a typed non-health ask is filtered the same way", async () => {
    const { request } = await store.createRequest({ questionText: "a cafe to work from", arriveAtMinutes: 11 * 60 });
    assert.ok(!request.picks.some((p) => p.name === "City Hospital"));
  });
});

test("the name net alone catches a chain typed only as a mall", async () => {
  const { isGroceryStoreName } = await import("../../src/frontend/lib/rules.ts");
  assert.ok(isGroceryStoreName("DMart – Vijayawada"));
  assert.ok(isGroceryStoreName("Big Bazaar, MG Road"));
  assert.ok(!isGroceryStoreName("Phoenix Marketcity"), "a real mall is not grocery");
});
