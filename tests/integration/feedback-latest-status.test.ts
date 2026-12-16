/* PM 2026-12-16, two rules about the likes/dislikes list:
   1. Like, dislike, re-like, re-dislike the SAME item any number of times -
      the list shows the LATEST status only, with the date and time it was
      given. No row per press.
   2. A like/dislike row on the profile has NO Remove button - feedback is
      changed only from the curation page.

   Run: node --test tests/integration/feedback-latest-status.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { setPlacesClientForTests, seedBackedPlacesStubForTests } from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);

const CONTROLS = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/me/Controls.tsx"), "utf8");

async function asNewcomer(): Promise<void> {
  const r = auth.createAccount({ email: `fb-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  areas.resetAreasForTests("city-blr", []);
  areas.setAreaFetcherForTests(async () => [
    { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
  ]);
  await areas.getAreas();
  const a = areas.areaByName("Koramangala")!;
  store.setSearchArea(a.id);
}

async function aPick() {
  const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
  const pick = request.picks[0];
  assert.ok(pick, "the request has a pick");
  return pick;
}

const statusRows = () =>
  store.meView().learnings.filter((l) => l.source === "feedback" && l.itemStatus);

beforeEach(async () => {
  store.resetForTests?.();
  await asNewcomer();
});

describe("one row per item, latest status only, with the time", () => {
  test("like, dislike, re-like, re-dislike collapses to the last answer", async () => {
    const pick = await aPick();
    store.recordFeedback(pick.id, "like", null);
    store.recordFeedback(pick.id, "not_for_me", "too_costly");
    store.recordFeedback(pick.id, "like", null);
    store.recordFeedback(pick.id, "not_for_me", "too_far");

    const rows = statusRows().filter((l) => l.placeId === pick.placeId);
    assert.equal(rows.length, 1, "exactly one status row for the item, not four");
    assert.equal(rows[0].itemStatus, "dislike", "the latest answer wins");
    assert.match(rows[0].statement, /^Disliked /, "the row says the latest status");
    assert.ok(rows[0].at, "the row carries the date and time of the latest answer");
  });

  test("a different item keeps its own row - only same-item presses collapse", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const [a, b] = request.picks;
    store.recordFeedback(a.id, "like", null);
    store.recordFeedback(b.id, "not_for_me", "too_loud");
    store.recordFeedback(a.id, "not_for_me", "too_far"); // a flips to dislike; b's row untouched
    const rows = statusRows();
    assert.equal(rows.length, 2, "two items, two rows");
    assert.equal(rows.find((l) => l.placeId === a.placeId)?.itemStatus, "dislike", "a shows its latest");
    assert.equal(rows.find((l) => l.placeId === b.placeId)?.itemStatus, "dislike");
  });

  test("toggling a like off leaves no status row for the item", async () => {
    const pick = await aPick();
    store.recordFeedback(pick.id, "like", null);
    store.recordFeedback(pick.id, "like", null); // toggle off
    assert.equal(statusRows().filter((l) => l.placeId === pick.placeId).length, 0);
  });

  test("repeating the same dislike reason writes the preference line once", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const [a, b] = request.picks;
    store.recordFeedback(a.id, "not_for_me", "too_costly");
    store.recordFeedback(b.id, "not_for_me", "too_costly");
    const reasonRows = store.meView().learnings.filter((l) =>
      l.source === "feedback" && !l.itemStatus && /too expensive/i.test(l.statement));
    assert.equal(reasonRows.length, 1, "the preference line is written once, not per press");
  });
});

describe("no Remove on like/dislike rows (PM 2026-12-16)", () => {
  test("a feedback-sourced learning row renders no Remove form", () => {
    assert.match(CONTROLS, /\{source !== "feedback" && \(/,
      "the Remove form renders only for non-feedback learnings");
    assert.match(CONTROLS, /from your \{source\}\{when \? ` · \$\{when\}` : ""\}/,
      "the row shows the date and time of the latest answer");
  });
});
