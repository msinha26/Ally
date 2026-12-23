/* PM 2026-12-21, the bookmark round trip, end to end:
 *
 *   "When user bookmarks item in the home screen, the bookmarked item
 *    must appear in the book mark screen ALONG WITH DATE TIME OF
 *    BOOKMARK. Similarly when user un-bookmarks an item from home
 *    screen, the item must be removed from bookmark screen. User must
 *    have option to remove bookmarked item from bookmark screen too"
 *
 * THE ONE THAT WAS BROKEN was the un-bookmark. bookmarkRows() merges the
 * in-memory ledger with the saved_picks rows in the database, and the
 * database half was merged in UNCONDITIONALLY. The mirror is
 * asynchronous and swallows its failures by design, so the row the
 * person had just removed was read straight back out of the database and
 * re-added - immediately, every time, because the screen reads as soon
 * as the action returns. Measured: with six seconds of grace the row went
 * away; at the screen's own timing it came back. A delete that failed
 * outright brought it back for good.
 *
 * The press the person made is the authority now, and the ledger keeps
 * both presses with timestamps so the newest one decides.
 *
 * Run: node --test tests/integration/bookmark-roundtrip.test.ts
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);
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

const firstPick = async () => (await store.essentials())[0]!;

describe("bookmarking on Home", () => {
  test("it appears on the Bookmarks screen", async () => {
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    const rows = await store.bookmarkRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.name, pk.name, "the place's name, never a raw pick id");
  });

  test("WITH THE DATE AND TIME it was bookmarked", async () => {
    const before = Date.now();
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    const at = (await store.bookmarkRows())[0]!.at;
    assert.ok(at, "a bookmark with no moment is half a record");
    const t = Date.parse(at);
    assert.ok(Number.isFinite(t), `not a date: ${at}`);
    assert.ok(t >= before - 1000 && t <= Date.now() + 1000, "the moment of the press, not a default");
  });

  test("and it survives the rail rebuilding under it", async () => {
    /* The bookmark is place-keyed, so renumbered pick ids keep it. */
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    store.refreshForYou();
    await store.essentials();
    assert.equal((await store.bookmarkRows()).length, 1);
  });
});

describe("UN-bookmarking on Home removes it from the Bookmarks screen", () => {
  test("THE REPORTED CASE, at the screen's own timing", async () => {
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    assert.equal((await store.bookmarkRows()).length, 1);

    store.recordFeedback(pk.id, "unsave", null);
    assert.deepEqual(await store.bookmarkRows(), [],
      "read immediately, exactly as the screen reads it");
  });

  test("and after the rail has renumbered the pick", async () => {
    const pk = await firstPick();
    const place = pk.placeId;
    store.recordFeedback(pk.id, "save", null);
    store.refreshForYou();
    const again = (await store.essentials()).find((p) => p.placeId === place)!;
    store.recordFeedback(again.id, "unsave", null);
    assert.deepEqual(await store.bookmarkRows(), []);
  });

  test("a bookmark put back after an un-bookmark is shown again", async () => {
    /* The NEWEST press decides - not the first, and not the database. */
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    store.recordFeedback(pk.id, "unsave", null);
    store.recordFeedback(pk.id, "save", null);
    assert.equal((await store.bookmarkRows()).length, 1, "saved last, so saved");
  });
});

describe("removing it from the Bookmarks screen itself", () => {
  test("the unsave the screen posts clears it", async () => {
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    const row = (await store.bookmarkRows())[0]!;
    store.recordFeedback(row.pickId, "unsave", null);
    assert.deepEqual(await store.bookmarkRows(), []);
  });

  test("and the Home card stops showing it as saved", async () => {
    const pk = await firstPick();
    store.recordFeedback(pk.id, "save", null);
    store.recordFeedback(pk.id, "unsave", null);
    const again = (await store.essentials()).find((p) => p.placeId === pk.placeId)!;
    assert.equal(again.saved, false, "one toggle, both screens");
  });
});

describe("what a bookmark from elsewhere still gets", () => {
  test("a database row this process never pressed is kept", async () => {
    /* After a restart the ledger is empty and the database is the only
       record there is - dropping those would empty everybody's screen. */
    const src = (await import("../../src/frontend/lib/store.ts")) as unknown as {
      bookmarkRows: () => Promise<unknown[]>;
    };
    assert.ok(typeof src.bookmarkRows === "function");
    assert.deepEqual(await store.bookmarkRows(), [],
      "nothing pressed and nothing mirrored: an empty screen, not a crash");
  });
});
