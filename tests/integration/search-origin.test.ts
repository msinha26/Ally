import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

/* PM 2026-12-14, verbatim: "When user entered landmark - tibet road, AI
   must display the curated recommendation by analysing user information
   (profile, likes, etc) and list of AREAS, events etc fetched by the API
   for the landmark. Currently, no curation is fetched when user enters
   landmark. ... Ensure that if user enters landmark, or tabs to ensure
   that system fetches current location, then area selection in dropdown
   must default to 'not selected'. At any time, user do any of the 3 -
   select area from dropdown or enter landmark or select so that browser
   fetches current location. If user selects landmark, then current
   location (if fetched) should be reset. If user selects current
   location ... then area dropdown must default to not selected, and
   landmark value entered must be removed from the textbox."

   Three controls, one question. Each sets the area curation runs on and
   clears the other two, and only a pick from the dropdown shows IN the
   dropdown. */

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: "where@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
});

describe("a typed landmark curates, instead of only captioning", () => {
  test("THE REPORT: a landmark naming an area sets the area curation runs on", async () => {
    const { areaId, notFound } = await store.resolveLandmark("near Koramangala 5th block");
    assert.equal(notFound, false, "a landmark inside a known area must be placeable");
    assert.ok(areaId, "and it must resolve to an area");
    store.setSearchFromLandmark("near Koramangala 5th block", areaId);
    assert.equal(store.searchAreaId(), areaId, "curation runs on the landmark's area");
  });

  test("a landmark nothing can place keeps the words and curates nowhere", async () => {
    /* "Tibet Road" is not one of the city's areas, and without a map key
       there is nothing else to ask - so the honest answer is that it
       could not be placed, never a silent empty rail. */
    const { areaId, notFound } = await store.resolveLandmark("Tibet Road");
    assert.equal(notFound, true);
    assert.equal(areaId, null);
    store.setSearchFromLandmark("Tibet Road", areaId);
    assert.equal(store.searchOrigin(), "landmark", "the words are still the person's");
  });

  test("the landmark is resolved to an AREA, never to a stored coordinate", async () => {
    const r = await store.resolveLandmark("near Koramangala 5th block");
    for (const forbidden of ["lat", "lng", "latitude", "longitude", "point"])
      assert.ok(!(forbidden in (r as Record<string, unknown>)),
        `a landmark must not carry a ${forbidden} out of the client (PRD 10.3, R-08)`);
  });
});

describe("only one of the three says where, at any time", () => {
  test("a landmark leaves the dropdown showing nothing chosen", async () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchArea(area.id);
    assert.equal(store.selectedAreaId(), area.id, "a pick from the dropdown shows there");

    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.equal(store.selectedAreaId(), "", "a landmark is not a pick from the dropdown");
    assert.equal(store.searchAreaId(), area.id, "but curation still has an area to run on");
  });

  test("the current location clears the landmark and the dropdown", () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.ok(store.currentUser().searchLandmark);

    store.setSearchFromPosition(areas.areaByName("Indiranagar")!.id);
    assert.equal(store.currentUser().searchLandmark, null, "the landmark box is emptied");
    assert.equal(store.selectedAreaId(), "", "and the dropdown shows nothing chosen");
    assert.equal(store.searchOrigin(), "position");
  });

  test("picking an area clears a landmark and a fetched position", () => {
    store.setSearchFromPosition(areas.areaByName("Indiranagar")!.id);
    const area = areas.areaByName("HSR Layout")!;
    store.setSearchArea(area.id);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.currentUser().searchLandmark, null);
    assert.equal(store.selectedAreaId(), area.id);
  });

  test("clearing the landmark box leaves no stale area behind", () => {
    store.setSearchFromLandmark("near Koramangala 5th block", areas.areaByName("Koramangala")!.id);
    store.setSearchFromLandmark("", null);
    assert.equal(store.searchOrigin(), null);
    assert.equal(store.currentUser().searchLandmark, null);
  });
});

describe("an unplaceable landmark is said so, not silently answered elsewhere", () => {
  test("it does NOT fall back to the home area", () => {
    const home = areas.areaByName("HSR Layout")!;
    store.setSearchArea(home.id);
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");

    store.setSearchFromLandmark("Tibet Road", null);
    assert.equal(store.searchAreaId(), "",
      "curating the home area while the screen says Tibet Road answers a question nobody asked");
  });

  test("a placed landmark does curate", () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.equal(store.searchAreaId(), area.id);
  });

  test("the screen distinguishes 'nothing fits' from 'could not find that place'", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
    assert.match(src, /landmarkPlaced/);
    assert.match(src, /couldn&apos;t find \{landmark\} on the map/);
  });
});
