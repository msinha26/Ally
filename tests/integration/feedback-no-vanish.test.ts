/* PM 2026-12-16: like one recommendation, dislike another, then click the
   already-liked one again (toggle) - the rails must not empty out. The
   feedback-triggered rebuild used to throw/wipe: an uncaught
   rejectModelFacts killed the build and the checker's fail path set
   picks = []. */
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

test("like, dislike, like, then SWITCH the disliked one to like: rails stay populated (PM 2026-12-16)", async () => {
  const { request } = await store.createRequest({ questionText: "cafes and parks", arriveAtMinutes: 11 * 60 });
  const picks = request.picks;
  assert.ok(picks.length >= 3, "need three picks for this sequence");
  const [a, b, c] = picks;
  store.recordFeedback(a.id, "like", null);
  store.recordFeedback(b.id, "not_for_me", null);
  store.recordFeedback(c.id, "like", null);
  store.recordFeedback(b.id, "like", null); // switch B: dislike -> like
  assert.equal(store.isDisliked(b.id), false, "the dislike is replaced on the same item");
  assert.equal(store.isLiked(b.id), true);
  assert.equal(store.isLiked(a.id), true, "A's like untouched");
  assert.equal(store.isLiked(c.id), true, "C's like untouched");
  const fy = await store.forYou();
  assert.ok(fy.length > 0, "rails must not vanish after the switch");
});

test("PM 2026-12-16: a rebuild that comes back SHORTER after a toggle must not lose cards", async () => {
  /* The places stub answers 3 places on the first call, then only 1 -
     like a prominence-thinned live answer. Feedback wipes the home rails,
     the rebuild gets 1, and the last good list must backfill the rest. */
  const mk = (id: string, name: string) => ({
    id, displayName: name, location: { lat: 12.935, lng: 77.62 },
    distanceM: 500, rating: 4.5, userRatingCount: 100, priceLevelMinor: 200,
    openingHours: { 0: ["00:00", "23:59"], 1: ["00:00", "23:59"], 2: ["00:00", "23:59"], 3: ["00:00", "23:59"], 4: ["00:00", "23:59"], 5: ["00:00", "23:59"], 6: ["00:00", "23:59"] } as never,
    reviewSummary: null, qualities: [], categories: ["cafe"],
  });
  let thin = false;
  const thinning = {
    async searchNearby() {
      const all = [mk("p1", "Cafe One"), mk("p2", "Cafe Two"), mk("p3", "Cafe Three")];
      return { places: thin ? all.slice(0, 1) : all, sourceName: "t", attributionUrl: "", degraded: false };
    },
  };
  const integ = await import("../../src/frontend/lib/integrations/index.ts");
  integ.setPlacesClientForTests(thinning as never);
  const { request } = await store.createRequest({ questionText: "cafes and parks", arriveAtMinutes: 11 * 60 });
  const fy1 = await store.forYou();
  const before = fy1.length;
  assert.ok(before >= 2, `first build has several picks (got ${before})`);
  thin = true; /* the next fetch comes back prominence-thinned */
  store.recordFeedback(request.picks[0].id, "like", null);
  store.recordFeedback(request.picks[0].id, "like", null); /* toggle off */
  const fy2 = await store.forYou(); /* rebuild: stub now returns 1 */
  assert.ok(fy2.length >= before, `no card may vanish after a toggle (had ${before}, got ${fy2.length})`);
  integ.setPlacesClientForTests((await import("../../src/frontend/lib/integrations/index.ts")).seedBackedPlacesStubForTests);
});

test("a flaky rebuild after feedback (empty or throwing fetch) never empties the rails (PM: curation vanished again)", async () => {
  const { setPlacesClientForTests, seedBackedPlacesStubForTests } = await import("../../src/frontend/lib/integrations/index.ts");
  const fy0 = await store.forYou();
  const es0 = await store.essentials();
  assert.ok(fy0.length > 0 && es0.length > 0);
  /* like -> refreshForYou saves last-good and clears the cache */
  store.recordFeedback(fy0[0].id, "like", null);
  /* the rebuild now comes back EMPTY (provider flake) */
  setPlacesClientForTests({ search: async () => ({ places: [] }), placeDetails: async () => null } as never);
  const fy1 = await store.forYou();
  const es1 = await store.essentials();
  assert.ok(fy1.length > 0, "forYou rail restored from last-good, not vanished");
  assert.ok(es1.length > 0, "essentials rail restored from last-good, not vanished");
  /* and a THROWING rebuild is equally covered */
  store.recordFeedback(fy1[0].id, "not_for_me", null);
  setPlacesClientForTests({ search: async () => { throw new Error("429"); }, placeDetails: async () => null } as never);
  const fy2 = await store.forYou();
  assert.ok(fy2.length > 0, "throwing rebuild also falls back to last-good");
  setPlacesClientForTests(seedBackedPlacesStubForTests);
});

test("the housing answer screen carries no 'Also try' website backup section (redundant)", () => {
  const askPage = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "ask", "[requestId]", "page.tsx"),
    "utf8",
  );
  assert.ok(!/Also try/.test(askPage), "no Also-try block on the Find-a-place screen");
  assert.ok(!/ModeChips/.test(askPage), "no Answer/Find-a-place/Find-company mode tabs on a single request screen");
  assert.ok(!/nobroker|housing\.com/i.test(askPage));
  /* the expected flow's map label and exact-area pins stay */
  const peoplePage = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "requests", "[requestId]", "people", "page.tsx"),
    "utf8",
  );
  assert.match(peoplePage, /of \$\{areaName\} were asked \(housing: this area only\)/);
});

describe("safeRail falls back to the last good list, never [] (PM 2026-12-17, constitutional)", () => {
  test("home page passes lastGoodHomeList as the safeRail fallback for both curation rails", () => {
    const home = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
    assert.match(home, /safeRail\(essentials\(\), lastGoodHomeList\("r-essentials"\)\)/);
    assert.match(home, /safeRail\(forYou\(\), lastGoodHomeList\("r-foryou"\)\)/);
    assert.ok(!/safeRail\(essentials\(\), \[\]/.test(home), "essentials must not fall back to []");
    assert.ok(!/safeRail\(forYou\(\), \[\]/.test(home), "forYou must not fall back to []");
  });

  test("the store exposes the last good list per rail", async () => {
    const e1 = await store.essentials();
    const f1 = await store.forYou();
    assert.ok(e1.length > 0 && f1.length > 0);
    store.recordFeedback(e1[0].id, "like", null);
    store.recordFeedback(f1[0].id, "not_for_me", "too_far");
    assert.ok(store.lastGoodHomeList("r-essentials").length > 0, "essentials last-good kept");
    assert.ok(store.lastGoodHomeList("r-foryou").length > 0, "forYou last-good kept");
    /* and the rails themselves are still populated after the clicks */
    assert.ok((await store.essentials()).length > 0);
    assert.ok((await store.forYou()).length > 0);
  });
});

describe("a crossed-out item never comes back - not after Plan, not after more feedback (PM 2026-12-17)", () => {
  test("hide -> planView -> rails still exclude it; a later like does not revive it", async () => {
    const e0 = await store.essentials();
    const f0 = await store.forYou();
    assert.ok(e0.length > 0 && f0.length > 0);
    const victim = [...e0, ...f0][0];
    assert.ok(victim.placeId, "the card carries a place id");
    store.hidePlace(victim.placeId!, victim.id);
    const gone = (ps: Array<{ placeId: string | null }>) => !ps.some((p) => p.placeId === victim.placeId);
    assert.ok(gone(await store.essentials()), "hidden right after crossing out");
    assert.ok(gone(await store.forYou()));
    store.planView(); // visiting the Plan tab
    assert.ok(gone(await store.essentials()), "still hidden after visiting Plan");
    assert.ok(gone(await store.forYou()), "still hidden after visiting Plan");
    store.recordFeedback((await store.forYou())[0].id, "like", null); // more feedback -> rebuild
    assert.ok(gone(await store.essentials()), "a later like must not revive the crossed-out item");
    assert.ok(gone(await store.forYou()));
    assert.ok(store.isHiddenPlace(victim.placeId!));
  });
});

describe("bookmarks survive a rebuild and unsave removes them (PM 2026-12-17 bug)", () => {
  test("3 bookmarked items all show on the bookmark screen, latest first, even after a rebuild; unsave removes", async () => {
    const e = await store.essentials();
    const f = await store.forYou();
    const three = [...e, ...f].slice(0, 3);
    assert.ok(three.length === 3);
    for (const p of three) store.recordFeedback(p.id, "save", null);
    let saved = store.savedPicks();
    assert.equal(saved.length, 3, "all three visible right after bookmarking");
    /* a like on another item rebuilds the rails and renumbers pick ids */
    store.recordFeedback((await store.forYou())[0].id, "like", null);
    saved = store.savedPicks();
    assert.equal(saved.length, 3, "still all three after the rebuild - the bug was these vanished");
    const ats = saved.map((p) => store.savedPickAt(p.placeId!)!);
    for (let i = 1; i < ats.length; i++) assert.ok(ats[i - 1] >= ats[i], "latest bookmark first (ties allowed)");
    /* un-bookmark from the curation list removes it from the bookmark screen */
    store.recordFeedback(three[0].id, "unsave", null);
    assert.equal(store.savedPicks().length, 2);
    assert.ok(!store.savedPicks().some((p) => p.placeId === three[0].placeId));
  });
});

describe("a rail NEVER renders empty while the city has anything (PM 2026-12-17, fix it forever)", () => {
  test("an empty area-scoped build widens once to the city ceiling and rebuilds", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const widen = src.match(/if \(req\.picks\.length === 0\) \{\s*req\.radiusKm = rules\.PLACE_RADIUS_KM;[\s\S]*?reviveIfEmpty\(req\);\s*\}/g) ?? [];
    assert.equal(widen.length, 2, "both home rails widen-once to the city-wide ceiling when empty");
  });

  test("liking every essential still leaves the rail populated", async () => {
    for (let i = 0; i < 6; i++) {
      const e = await store.essentials();
      if (e.length === 0) break;
      const unliked = e.find((p) => !store.isLiked(p.id));
      if (!unliked) break;
      store.recordFeedback(unliked.id, "like", null);
    }
    const e = await store.essentials();
    assert.ok(e.length > 0, "essentials never empty after liking everything");
    assert.ok(store.lastGoodHomeList("r-essentials").length > 0);
  });
});

test("trace check: exactly one widen block per rail, to the 20km ceiling, never reset to 5km (PM 2026-12-17)", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const widen20 = src.match(/req\.radiusKm = rules\.PLACE_RADIUS_KM;/g) ?? [];
  const widen5 = src.match(/req\.radiusKm = rules\.NEARBY_RADIUS_KM;/g) ?? [];
  assert.equal(widen20.length, 2, "both rails widen to the 20km ceiling exactly once");
  assert.equal(widen5.length, 0, "no widen block may reset the radius back to 5km (the vanish bug)");
});

test("PM 2026-12-18: many like/dislike clicks in a row - no card ever vanishes from the rails", async () => {
  const e0 = await store.essentials();
  const f0 = await store.forYou();
  const before = new Set([...e0, ...f0].map((p) => p.placeId ?? p.id));
  assert.ok(before.size >= 5);
  let n = 0;
  for (const p of [...e0, ...f0]) {
    store.recordFeedback(p.id, n % 2 === 0 ? "like" : "not_for_me", null);
    store.refreshForYou();
    n++;
  }
  const e1 = await store.essentials();
  const f1 = await store.forYou();
  const after = new Set([...e1, ...f1].map((p) => p.placeId ?? p.id));
  const vanished = [...before].filter((x) => !after.has(x));
  assert.equal(vanished.length, 0, `cards vanished: ${vanished.join(",")}`);
  assert.ok(e1.length > 0 && f1.length > 0, "rails stay populated");
});

test("PM 2026-12-18: the area-membership filter only counts as a hard filter when it actually removed candidates; a same-length rebuild with a different tail is backfilled, not dropped", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  /* 2026-12-21: the area filter removes NOTHING any more, so it never
     marks (PM: "fill up with nearby places from the next locality" - the
     membership test became the ranking). The set and the suppression
     below stay, because they are what the backfill reads, and because a
     hard filter that does remove candidates may be added here again. */
  assert.match(src, /areaFilteredRequests\.delete\(req\.id\);/,
    "nothing is removed for being next door, so nothing is marked");
  /* Since 2026-12-20 the backfill is a MERGE that keeps the order the person
     already saw, not a loop that appends what went missing. It still covers
     the same-length-different-tail replacement this test was written for,
     and it additionally covers the case that appending could never fix: a
     card the rebuild merely REORDERED below the display cap, which left the
     screen while the list still held it (PM report 2026-12-20). The hard
     filters - area membership, crossed out, absolute no - still win, now by
     declining to revive rather than by skipping the backfill wholesale. */
  assert.match(src, /const mayRevive = !areaFilteredRequests\.has\(req\.id\);/,
    "the area filter must still suppress revival");
  assert.match(src, /req\.picks = mergeKeepingOrder\(/,
    "a replacement, a reorder and a shorter list are all reconciled by order");
  assert.match(src, /if \(!cur \|\| r\.picks\.length >= cur\.length\) lastGoodHomeLists\.set/,
    "the last good list only grows, never shrinks");
});

test("PM 2026-12-18: demo locals exist for ANY ask with an area, so the map has pins in dev - including a default places ask", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  assert.match(src, /if \(req\.areaId\) \{\s*ensureDemoLocals\(req\.areaId, 10\);/,
    "the demo pool is ensured for any request with an area, not only ask_locals/housing/company");
});
