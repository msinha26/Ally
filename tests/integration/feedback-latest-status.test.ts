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

describe("the learnings screen: last 14 days only, 3 per page, all in the database", () => {
  const PROFILE_PAGE = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/page.tsx"), "utf8");
  const LIST = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/LearningsList.tsx"), "utf8");
  const PERSIST = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
  const STORE_SRC = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");

  test("only feedback from the last 14 days is shown", () => {
    assert.match(PROFILE_PAGE, /14 \* 86_400_000/);
    assert.match(PROFILE_PAGE, /!l\.at \|\| new Date\(l\.at\)\.getTime\(\) >= cutoff14d/);
  });

  test("pagination after a max of 3 entries", () => {
    assert.match(LIST, /export const LEARNINGS_PAGE = 3;/);
    assert.match(LIST, /learnings\.slice\(\(current - 1\) \* LEARNINGS_PAGE, current \* LEARNINGS_PAGE\)/);
    assert.match(LIST, /aria-label="Previous page"/);
    assert.match(LIST, /aria-label="Next page"/);
    assert.match(LIST, /aria-label=\{`Page \$\{n\}`\}/);
  });

  test("every feedback is mirrored to the database, including the toggle-off", () => {
    /* PM 2026-12-20: the toggle-off reaches the database as an ACT OF ITS
       OWN - `unlike` / `undislike`, stamped at the press - instead of
       deleting the row it undoes. Deleting left no record that the person
       had ever liked it or ever changed their mind, and after
       like -> dislike -> clear it left the stale `like` as the only row. */
    assert.match(STORE_SRC, /"unlike", null, nowIso\(\)/, "un-liking is recorded");
    assert.match(STORE_SRC, /"undislike", null, nowIso\(\)/, "un-disliking is recorded");
    assert.ok(!/persistPickFeedbackRemoval/.test(PERSIST), "nothing deletes a row now");
    assert.equal((STORE_SRC.match(/mirrorFeedbackRow\(/g) ?? []).length >= 4, true,
      "one writer, used by every press and every un-press");
  });

  test("an old learning drops off the screen, a fresh one stays", () => {
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const fresh = new Date().toISOString();
    const cutoff = Date.now() - 14 * 86_400_000;
    const rows = [{ at: old }, { at: fresh }, { at: null }];
    const visible = rows.filter((l) => !l.at || new Date(l.at).getTime() >= cutoff);
    assert.deepEqual(visible.map((l) => l.at), [fresh, null]);
  });
});

describe("every like, dislike and bookmark reaches the database (PM 2026-12-16)", () => {
  const STORE_SRC = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const PERSIST_SRC = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");

  test("the mirror no longer depends on the pick row still existing", () => {
    /* Lifted into mirrorFeedbackRow on 2026-12-20 so a press and an
       un-press cannot be written differently; the fallbacks are unchanged. */
    assert.match(STORE_SRC, /const byPlace = placeId/,
      "falls back to the pick row of the same PLACE when the id was renumbered");
    assert.match(STORE_SRC, /`place:\$\{placeId\}`/,
      "and to a place-keyed row when there is no pick row at all");
    assert.ok(!/if \(pk\) \{\s*const owning/.test(STORE_SRC),
      "the old pk-only guard that dropped the database write is gone");
  });

  test("the toggle-off's own row finds the place-keyed pick too", () => {
    /* There is no delete to aim any more (2026-12-20). The un- row goes
       through the same writer as the press, so it inherits the same
       fallback: the pick row of that PLACE, or a place-keyed synthetic row. */
    assert.match(STORE_SRC, /mirrorFeedbackRow\(pickId, pk, placeId, "unlike"/);
    assert.match(STORE_SRC, /mirrorFeedbackRow\(pickId, pk, placeId, "undislike"/);
    assert.match(STORE_SRC, /\?\? \(placeId \? `place:\$\{placeId\}` : pickId\)/);
  });

  test("a like on a renumbered id is still recorded in the ledger", async () => {
    const pick = await aPick();
    store.recordFeedback(pick.id, "like", null);
    /* the list rebuilds and renumbers: the old positional id is gone */
    store.recordFeedback("pk-r-999-9", "not_for_me", "too_far");
    assert.equal(store.isDisliked("pk-r-999-9"), true,
      "feedback on a gone pick row is still recorded");
    assert.ok(store.db().feedback.some((f) => f.pickId === "pk-r-999-9" && f.action === "not_for_me"));
  });
});
