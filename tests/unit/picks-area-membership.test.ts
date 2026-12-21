/* PM report 2026-12-14, screenshot "Screenshot 2026-12-14 at 4.57.25 PM.png":
   the Home curation showed places 2-4 km away in other localities (Sikulpuikawm,
   Zemabawk) under an attached area, with the PM's instruction verbatim:
   "Verify whether these places belong to the attached area in Sairang >>>>>".

   The defect: buildPicksAsync fetched everything within a 5 km radius of the
   area centroid and never checked that a place actually BELONGS to the
   attached area, so neighbouring localities' places were shown as picks of
   this area. The fix was a HARD FILTER: a candidate was kept only when the
   nearest area to its own coordinates WAS the attached area.

   SUPERSEDED 2026-12-21, by the PM, asked directly. The hard filter had
   two faults that could not be fixed while it stayed hard. It was
   all-or-nothing - it stepped aside only when NOBODY matched, so one
   match discarded everybody else - and "nearest centroid" is a Voronoi
   cell whose size is an accident of registry density. Aizawl has a
   handful of areas and the cell is most of the locality; Bengaluru's
   live registry has 298 and the cell is a few hundred metres against a
   five-kilometre search radius. Measured at KR Puram: two of 43
   candidates were nearest to its centroid, forty-one were deleted -
   every cafe and eatery among them - and the rail rendered a cinema and
   a convention centre.

   Asked whether a thin area should show only its own places or fill up
   from the next locality, the PM chose: "fill up with nearby places
   from the next locality."

   So the 2026-12-14 rule survives as the RANKING rather than as a
   filter. This area's own places come first, always; the neighbours
   fill what is left rather than the rail going short. The screens say
   "near {area}" instead of "in {area}" to match, and every card prints
   its own measured distance. These pins hold the new behaviour, and the
   old intent inside it. */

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

test("this area's own places come FIRST (PM 2026-12-14, as a ranking since 2026-12-21)", async () => {
  const attached = store.searchAreaId();
  assert.equal(areas.areaById(attached)?.name, "Dawrpui Vengthar");
  const picks = await store.forYou();
  assert.ok(picks.length > 0, "the rail is not empty");
  assert.equal(picks[0]!.placeId, "place-dawrpui",
    "Dawrpui Vengthar's own place leads its own rail");
});

test("and a neighbouring locality's place FILLS UP behind them, never ahead", async () => {
  /* PM 2026-12-21: "fill up with nearby places from the next locality."
     Sairang's cafe is 6.2 km away and belongs to Sairang - it may be
     shown, because Dawrpui has only the one of its own, but it may
     never outrank Dawrpui's. */
  const picks = await store.forYou();
  const own = picks.findIndex((p) => p.placeId === "place-dawrpui");
  const next = picks.findIndex((p) => p.placeId === "place-sairang");
  assert.ok(own > -1, "the attached area's own place is still there");
  if (next > -1) assert.ok(own < next, "the neighbour must rank below");
});

test("NOTHING IS DISCARDED for being next door - the rail never goes short for it", async () => {
  const picks = await store.forYou();
  assert.ok(picks.length >= 2,
    "both places survive: the old filter kept one and deleted the other");
});

test("the same holds for the Essentials rail, and follows the dropdown", async () => {
  const basics = await store.essentials();
  assert.ok(basics.length > 0);
  assert.equal(basics[0]!.placeId, "place-dawrpui", "Dawrpui's own leads while Dawrpui is attached");

  const sa = areas.areaByName("Sairang");
  assert.ok(sa, "Sairang is in the registry");
  store.setSearchArea(sa.id);
  const picks = await store.forYou();
  assert.ok(picks.length > 0);
  assert.equal(picks[0]!.placeId, "place-sairang",
    "switch the attached area and the lead switches with it");
});

test("the screens say NEAR the area, not IN it, now that a neighbour may appear", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const home = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  assert.match(home, /what you need to function here, near \{areaName\}/);
  assert.match(home, /<span className="muted" style=\{\{ fontSize: 12 \}\}>near \{areaName\}<\/span>/);
  assert.ok(!/>in \{areaName\}</.test(home),
    "\"in\" would be a claim Ally cannot make about a place a few streets over");
});
