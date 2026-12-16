/* PM 2026-12-16: like one recommendation, dislike another, then click the
   already-liked one again (toggle) - the rails must not empty out. The
   feedback-triggered rebuild used to throw/wipe: an uncaught
   rejectModelFacts killed the build and the checker's fail path set
   picks = []. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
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
  const r = auth.createAccount({ email: "v@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

test("like, dislike, then toggle the like back off: recommendations do not vanish", async () => {
  const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
  const picks = request.picks;
  assert.ok(picks.length >= 2, "need at least two picks to test");
  store.recordFeedback(picks[0].id, "like", null);
  store.recordFeedback(picks[1].id, "not_for_me", null);
  store.recordFeedback(picks[0].id, "like", null); // toggle off
  assert.equal(store.isLiked(picks[0].id), false, "the like toggled off");
  assert.equal(store.isDisliked(picks[1].id), true, "the dislike stays");
  assert.ok(store.requestById(request.id)!.picks.length > 0, "the ask's own picks stay");
  /* The home rails rebuild after the like cleared their cache; an empty or
     failed rebuild must fall back to the last good list, not vanish. */
  const fy = await store.forYou();
  assert.ok(fy.length > 0, "Curated-for-you must not be empty after the feedback sequence");
  const es = await store.essentials();
  assert.ok(Array.isArray(es), "Essentials rail must still render a list");
});
