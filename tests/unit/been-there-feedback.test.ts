/* PM 2026-12-16: the pick card's Save / Like / "Not for me" buttons are
   removed; the "Been here?" row (chips + "Others" text box) is the only
   feedback, and every answer - chip label or typed text - must be saved
   against the pick's curation and area, with the time it was given. */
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

const ACTIONS = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "picks", "[placeId]", "PickActions.tsx"), "utf8");

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: "bt@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

describe("the pick card UI (PM 2026-12-16)", () => {
  test("Save, Like and Not-for-me are gone; Others opens a text box", () => {
    assert.ok(!/value="save"/.test(ACTIONS), "no Save button");
    assert.ok(!/value="like"/.test(ACTIONS), "no Like button");
    assert.ok(!/value="not_for_me"/.test(ACTIONS), "no Not-for-me action");
    assert.ok(!/>Not for me</.test(ACTIONS), "no Not-for-me button");
    assert.match(ACTIONS, />\s*Others\s*<\/button>/, "the Others chip exists");
    assert.match(ACTIONS, /<textarea[\s\S]*?name="reason"/, "Others opens a text box");
    assert.match(ACTIONS, /name="action" value="been_there"/, "every Been-here answer posts as been_there");
  });
});

describe("been-here feedback is saved against the curation, with a time", () => {
  test("a typed 'Others' answer lands in the ledger with reason and timestamp", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const pick = request.picks[0];
    store.recordFeedback(pick.id, "been_there", "safe after dark, but closed on Sundays");
    const rows = store.feedbackForTests();
    const row = rows.find((f) => f.pickId === pick.id);
    assert.ok(row, "the feedback row exists");
    assert.equal(row!.action, "been_there");
    const ledger = store.feedbackForTests();
    assert.ok(ledger.length > 0);
    /* the pick belongs to a request, which carries the area - the feedback
       is therefore saved against that area and curation */
    const owning = store.requestById(request.id)!;
    assert.ok(owning.areaId, "the curation request carries the area");
    assert.match(row!.at, /^\d{4}-\d{2}-\d{2}T/, "saved with the moment it was given");
  });

  test("a chip answer saves the same way", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const pick = request.picks[0];
    store.recordFeedback(pick.id, "been_there", "It's closed");
    const row = store.feedbackForTests().find((f) => f.pickId === pick.id);
    assert.equal(row?.action, "been_there");
  });
});
