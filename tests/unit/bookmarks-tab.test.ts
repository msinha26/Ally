/* PM 2026-12-16: Rhythm and Bookmarks are separate tabs. The Bookmarks
   tab lists what was bookmarked on curation (never added here), shows the
   bookmarked date, an editable note, and a bookmark-icon delete that also
   resets the icon on the curation card (place-keyed). */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const BM = readFileSync(join(F, "app", "(app)", "bookmarks", "page.tsx"), "utf8");
const NAV = readFileSync(join(F, "components", "Nav.tsx"), "utf8");

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: "bm@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

describe("the Bookmarks tab UI", () => {
  test("separate nav tabs; empty state always present; no add-bookmark control", () => {
    assert.match(NAV, /label: "Rhythm", href: "\/rhythm"/);
    assert.match(NAV, /label: "Bookmarks", href: "\/bookmarks"/);
    assert.match(BM, /No bookmarks yet/);
    assert.ok(!/action="save"/.test(BM), "no way to ADD a bookmark here - curation only");
    assert.match(BM, /name="action" value="unsave"/, "delete is the unsave toggle");
    assert.match(BM, /Bookmarked on/, "bookmarked date is shown");
    assert.match(BM, /name="action" value="note"/, "editable note form");
    assert.match(BM, /title="Remove the bookmark/, "hover explains the icon");
  });
});

describe("bookmark note, date, and delete-resets-icon", () => {
  test("note saved per place with a timestamp; unsave clears the place-keyed bookmark", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const pick = request.picks[0];
    store.recordFeedback(pick.id, "save", null);
    assert.ok(store.isSavedPick(pick.id));
    store.recordFeedback(pick.id, "note", "great for Sunday mornings");
    assert.equal(store.savedPickNote(pick.placeId!), "great for Sunday mornings");
    assert.ok(store.savedPickAt(pick.placeId!), "bookmarked-at recorded");
    /* delete from the bookmarks tab = unsave; the curation icon resets because it is place-keyed */
    store.recordFeedback(pick.id, "unsave", null);
    assert.ok(!store.isSavedPick(pick.id));
    assert.ok(!store.savedPicks().some((p) => p.placeId === pick.placeId), "gone from the bookmarks list");
  });
});
