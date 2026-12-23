/* PM 2026-12-20, the three gestures and the one rule they share:
 
   1. Pick ANOTHER area from the dropdown -> curation is rebuilt for the new
      area and this person's profile.
   2. Type ANOTHER landmark -> rebuilt for the new landmark and the profile.
   3. Walk somewhere else and tap "where am I" -> rebuilt for the new
      coordinates and the profile.
 
   What makes each of these work is that "where" is part of the rail's cache
   key, so a new where cannot be served a previous where's cached list - and
   cannot have it merged back in by the anti-vanish backfill either, which
   keys off the same id.
 
   Two landmarks in one area, and two taps in one area, are the hard cases:
   the AREA is unchanged, so before the scope key carried the landmark words
   and the gesture's sequence number they were literally the same key. */

import assert from "node:assert/strict";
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

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({
    email: `sw-${Math.random().toString(36).slice(2, 8)}@example.in`,
    password: "ally-demo-password", via: "email",
  });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
});

const twoAreas = () => {
  const all = areas.areasSnapshot();
  assert.ok(all.length >= 2, "the fixture must offer two areas to switch between");
  return [all[0]!, all[1]!] as const;
};

describe("1. another area from the dropdown", () => {
  test("the rail's identity follows the area", () => {
    const [a, b] = twoAreas();
    store.setSearchArea(a.id);
    const first = store.homeListId("r-foryou");
    store.setSearchArea(b.id);
    assert.notEqual(store.homeListId("r-foryou"), first,
      "a new area must not read the previous area's cached list");
  });

  test("picking an area clears a landmark that was set before it", () => {
    const [a, b] = twoAreas();
    store.setSearchFromLandmark("Tibet Road", a.id);
    store.setSearchArea(b.id);
    assert.equal(store.searchOrigin(), "area");
    assert.ok(!store.homeListId("r-foryou").includes("tibet"),
      "the old landmark must not survive in the new key");
  });
});

describe("2. another landmark in the box", () => {
  test("two landmarks IN THE SAME AREA are two different curations", () => {
    const [a] = twoAreas();
    store.setSearchFromLandmark("Tibet Road", a.id);
    const first = store.homeListId("r-foryou");
    store.setSearchFromLandmark("Lal Bazaar", a.id);
    assert.notEqual(store.homeListId("r-foryou"), first,
      "the area is the same, so only the landmark can tell these apart");
  });

  test("re-typing the same landmark is the same curation", () => {
    const [a] = twoAreas();
    store.setSearchFromLandmark("Tibet Road", a.id);
    const first = store.homeListId("r-foryou");
    store.setSearchFromLandmark("  tibet road  ", a.id);
    assert.equal(store.homeListId("r-foryou"), first,
      "case and padding are not a different place");
  });
});

describe("3. walking somewhere else and tapping again", () => {
  test("two taps IN THE SAME AREA are two different curations", () => {
    const [a] = twoAreas();
    store.setSearchFromPosition(a.id, 10);
    const first = store.homeListId("r-foryou");
    store.setSearchFromPosition(a.id, 11);
    assert.notEqual(store.homeListId("r-foryou"), first,
      "the person moved; the area did not. Only the gesture can tell them apart");
  });

  test("the key never carries the coordinate itself", () => {
    const [a] = twoAreas();
    store.setSearchFromPosition(a.id, 12);
    store.holdSearchOriginPoint({ lat: 12.9352, lng: 77.6245 });
    const key = store.homeListId("r-foryou");
    assert.ok(!/12\.9|77\.6/.test(key), "a point may not be held in a key (R-08)");
  });
});

describe("a stale gesture cannot steal the search origin", () => {
  test("setSearchFromPosition says whether it applied", () => {
    const [a, b] = twoAreas();
    assert.equal(store.setSearchFromPosition(a.id, 5), true, "a newer gesture applies");
    assert.equal(store.setSearchFromPosition(b.id, 4), false,
      "an older one is ignored - PM report 2026-12-16, the slow geolocation");
    assert.equal(store.searchAreaId(), a.id, "and the area it would have set is not set");
  });

  test("a stale position's COORDINATE is not filed either", async () => {
    /* The seq guard stopped the stale gesture from stealing the origin, but
       the action went on to hold its coordinate regardless - so the next
       rebuild searched from a place the person had already left, or from a
       position while they were on a landmark. */
    const [a] = twoAreas();
    store.setSearchFromLandmark("Tibet Road", a.id, 9);
    const applied = store.setSearchFromPosition(a.id, 3); // stale, arrives late
    assert.equal(applied, false);
    if (applied) store.holdSearchOriginPoint({ lat: 1, lng: 1 });
    assert.equal(store.searchOrigin(), "landmark", "the landmark still stands");
  });

  test("changing where forgets the point the previous gesture held", async () => {
    const [a, b] = twoAreas();
    store.setSearchFromPosition(a.id, 20);
    store.holdSearchOriginPoint({ lat: 12.9352, lng: 77.6245 });
    assert.notEqual(await store.searchOriginPoint(), null, "it is the origin while it is current");
    assert.equal(store.heldOriginPointCountForTests(), 1);

    store.setSearchArea(b.id, 21);
    assert.equal(await store.searchOriginPoint(), null,
      "an area pick has no finer origin");
    /* And the person's own location is GONE, not merely unused - it must
       not sit in memory for the rest of the TTL (PRD 10.3, R-08). */
    assert.equal(store.heldOriginPointCountForTests(), 0,
      "the previous gesture's point must be forgotten, not just ignored");
  });

  test("a new tap forgets the previous tap's position", () => {
    const [a] = twoAreas();
    store.setSearchFromPosition(a.id, 30);
    store.holdSearchOriginPoint({ lat: 12.9, lng: 77.6 });
    store.setSearchFromPosition(a.id, 31);
    assert.equal(store.heldOriginPointCountForTests(), 0,
      "walking somewhere else leaves nothing of where they were");
  });
});
