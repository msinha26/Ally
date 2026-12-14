/* PM report 2026-12-14, screenshot "Screenshot 2026-12-14 at 4.57.25 PM.png":
   the Home curation showed places 2-4 km away in other localities (Sikulpuikawm,
   Zemabawk) under an attached area, with the PM's instruction verbatim:
   "Verify whether these places belong to the attached area in Sairang >>>>>".

   The defect: buildPicksAsync fetched everything within a 5 km radius of the
   area centroid and never checked that a place actually BELONGS to the
   attached area, so neighbouring localities' places were shown as picks of
   this area. The fix: a candidate is kept only when the nearest area to the
   place's own coordinates IS the attached area (areaNearest, the same
   resolver the map pin uses); if the registry is too thin to verify anybody,
   the radius-based list stands so a sparse registry never empties the rail.
   These pins hold all three behaviours. */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { setPlacesClientForTests } from "../../src/frontend/lib/integrations/index.ts";
import type { PlacesClient, PlaceResult } from "../../src/frontend/lib/integrations/index.ts";

/* Two real-shaped Mizoram localities, ~4.5 km apart, as the attached-area
   registry. Sairang is the PM's named area; Dawrpui Vengthar is the one the
   screenshot's dropdown showed. */
const SAIRANG = { osmId: 1001, name: "Sairang", lat: 22.8000, lng: 92.7000 };
const DAWRPUI = { osmId: 1002, name: "Dawrpui Vengthar", lat: 22.8450, lng: 92.7350 };
const FAR = { osmId: 1003, name: "Far Corner", lat: 22.6000, lng: 92.6000 };

/* resetAreasForTests takes the city explicitly at head (no Bengaluru
   default any more, PM 2026-12-14); the extra argument is harmless on the
   older local signature, which defaults to city-blr anyway. Order matters:
   reset first (it clears the baseline and fetcher overrides), then inject. */
areas.resetAreasForTests("city-blr" as never);
areas.setAreaBaselineForTests([SAIRANG, DAWRPUI, FAR]);
areas.setAreaFetcherForTests(async () => null);
await areas.getAreas();

const HOURS: PlaceResult["openingHours"] = Object.fromEntries(
  [0, 1, 2, 3, 4, 5, 6].map((d) => [d, ["08:00", "22:00"] as [string, string]]),
);

function place(id: string, name: string, at: { lat: number; lng: number }): PlaceResult {
  return {
    id, displayName: name, location: at, distanceM: 400,
    rating: 4.2, userRatingCount: 120, priceLevelMinor: null,
    openingHours: HOURS, reviewSummary: null, qualities: ["close to you"], categories: ["cafe"],
  };
}

/* The stub serves one place inside Sairang and one inside Dawrpui Vengthar,
   both well within the 5 km fetch radius of either centroid - so radius
   alone cannot tell them apart; only area membership can. */
const BY_ID = new Map<string, PlaceResult>([
  ["place-sairang", place("place-sairang", "Sairang Cafe in Sairang, Aizawl", { lat: SAIRANG.lat, lng: SAIRANG.lng })],
  ["place-dawrpui", place("place-dawrpui", "Dawrpui Cafe in Dawrpui Vengthar, Aizawl", { lat: DAWRPUI.lat, lng: DAWRPUI.lng })],
]);

const stubPlaces: PlacesClient = {
  async searchNearby() {
    return {
      places: [...BY_ID.values()],
      sourceName: "Google Places (stub)",
      attributionUrl: "https://example.in/attribution",
      degraded: false,
    };
  },
  async placeDetails(id: string) {
    return BY_ID.get(id) ?? null;
  },
};
setPlacesClientForTests(stubPlaces);

function asSomebody(): void {
  const r = auth.createAccount({ email: "member@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  /* setActingUser points the registry at the ACTING PERSON's city, and a
     brand-new account has none - so since "REMOVE ALL DEFAULTS TO
     Bengaluru" (PM 2026-12-13, enforced in the registry 2026-12-14) that
     call leaves NO active city and the injected areas stop resolving.
     This fixture inherited the old Bengaluru default; it names its city
     explicitly instead, which is what the app does for a real person the
     moment their city is known. */
  store.currentUser().cityId = "city-blr";
  areas.setActiveCity("city-blr");
  store.applyOnboardingAnswers({ home_area: "Dawrpui Vengthar" } as never, "");
}

beforeEach(() => {
  store.resetStore();
  asSomebody();
});

test("PM 2026-12-14 verbatim \"Verify whether these places belong to the attached area in Sairang >>>>>\": every For-you pick belongs to the attached area", async () => {
  const attached = store.searchAreaId();
  assert.equal(areas.areaById(attached)?.name, "Dawrpui Vengthar");
  const picks = await store.forYou();
  assert.ok(picks.length > 0, "the rail is not empty");
  for (const p of picks) {
    const loc = BY_ID.get(p.placeId ?? "")?.location;
    assert.ok(loc, `pick ${p.name} must come from a place the client returned`);
    assert.equal(
      store.areaNearest(loc)?.id, attached,
      `pick "${p.name}" is shown under ${areas.areaById(attached)?.name} but its nearest area is ${store.areaNearest(loc)?.name}`,
    );
  }
  assert.ok(
    picks.every((p) => p.placeId === "place-dawrpui"),
    "the Sairang place must not appear among Dawrpui Vengthar's picks",
  );
});

test("the same verification holds for the Essentials rail and follows the dropdown", async () => {
  const basics = await store.essentials();
  assert.ok(basics.every((p) => p.placeId === "place-dawrpui"), "essentials are Dawrpui-only while Dawrpui is attached");

  const sa = areas.areaByName("Sairang");
  assert.ok(sa, "Sairang is in the registry");
  store.setSearchArea(sa.id);
  const picks = await store.forYou();
  assert.ok(picks.length > 0);
  assert.ok(
    picks.every((p) => p.placeId === "place-sairang"),
    "after switching the attached area to Sairang, only Sairang's own places may be shown",
  );
});

test("when no candidate can be verified as belonging to the attached area, the radius list stands (a sparse registry never empties the rail)", async () => {
  const far = areas.areaByName("Far Corner");
  assert.ok(far);
  store.setSearchArea(far.id);
  const picks = await store.forYou();
  /* Neither stub place is inside Far Corner, so the membership filter
     verifies nobody and the pre-fix radius behaviour is the fallback. */
  assert.equal(picks.length, 2, "the fallback keeps the radius-based list instead of an empty rail");
});
