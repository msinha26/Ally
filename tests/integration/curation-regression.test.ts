/* End-to-end curation regression (PM 2026-12-16), pinned:
   A. last gesture wins - dropdown / landmark / where-I-am each keep
      their control's value and drive curation
   B. like / dislike / bookmark / refresh never make a recommendation vanish
   C. cross-out (X) hides a place permanently, even in a fresh curation
   Run: node --test tests/integration/curation-regression.test.ts */
/* End-to-end curation regression (PM 2026-12-16):
   A. last-gesture persistence - dropdown / landmark / where-I-am
   B. like/dislike/bookmark never make a recommendation vanish
   C. cross-out (X) hides a place forever, across rebuilds and "refresh" */
import assert from "node:assert/strict";
import { test } from "node:test";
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

function ok(c: unknown, label: string) { assert.ok(c, label); }

async function fresh(email: string) {
  store.resetStore();
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
}

test("A. last gesture wins and the control keeps its value", async () => {
await fresh("origin2@example.in");
const list = areas.areasSnapshot();
const pick = list.find((a) => a.id === "area-hsr")!;
const pick2 = list.find((a) => a.id === "area-kora")!;
store.setSearchArea(pick.id, 100);
ok(store.selectedAreaId() === pick.id && store.searchOrigin() === "area", "dropdown pick: dropdown value is the pick");
store.setSearchFromLandmark("Koramangala 5th block", pick2.id, 50);   /* stale */
store.setSearchFromPosition(pick2.id, 60);                             /* stale */
ok(store.selectedAreaId() === pick.id && store.searchOrigin() === "area", "stale landmark/position cannot reset the dropdown");
store.setSearchFromLandmark("Koramangala 5th block", pick2.id, 200); /* newer landmark */
ok(store.selectedAreaId() === "" && store.searchAreaId() === pick2.id && store.currentUser().searchLandmark === "Koramangala 5th block", "landmark last: landmark text kept, dropdown honestly empty, curation on resolved area");
store.setSearchFromPosition(pick.id, 300);
ok(store.selectedAreaId() === "" && store.searchAreaId() === pick.id && store.searchOrigin() === "position", "where-I-am last: curation on resolved area, dropdown empty");
store.setSearchArea(pick2.id, 400);
ok(store.selectedAreaId() === pick2.id && store.searchOrigin() === "area", "dropdown again: value retained again");

});

test("B. like/dislike/bookmark never make items vanish", async () => {
await fresh("vanish@example.in");
store.setSearchArea("area-hsr", 1);
let es = await store.essentials();
let fy = await store.forYou();
const e0 = es.length, f0 = fy.length;
ok(e0 > 0 && f0 > 0, `rails build (essentials=${e0}, explore=${f0})`);
const all = [...es, ...fy];
for (let i = 0; i < all.length; i++) {
  const p = all[i];
  store.recordFeedback(p.id, i % 2 ? "not_for_me" : "like", null);
  if (i % 3 === 0) store.recordFeedback(p.id, "save", null);
  es = await store.essentials(); fy = await store.forYou();   /* rebuild after each feedback */
  ok(es.length >= 1 && fy.length >= 1, `after action ${i + 1} (${i % 2 ? "dislike" : "like"}${i % 3 === 0 ? "+save" : ""}): no rail emptied (e=${es.length}, f=${fy.length})`);
}
/* toggles on already-answered items */
store.recordFeedback(all[0].id, "like", null);   /* toggle the like off */
store.recordFeedback(all[0].id, "like", null);
store.recordFeedback(all[1].id, "not_for_me", null); /* toggle dislike off */
es = await store.essentials(); fy = await store.forYou();
ok(es.length >= 1 && fy.length >= 1, "after toggle-off rounds: rails still populated");
/* "refresh" = re-read (cached) */
es = await store.essentials(); fy = await store.forYou();
ok(es.length === (await store.essentials()).length && fy.length > 0, "re-read (refresh) keeps the rails");

});

test("C. cross-out (X) hides a place permanently", async () => {
await fresh("crossout@example.in");
store.setSearchArea("area-hsr", 1);
let es = await store.essentials(); let fy = await store.forYou();
const victim = fy[0];
ok(!!victim && !!victim.placeId, "have a card to cross out");
store.hidePlace(victim.placeId!);
es = await store.essentials(); fy = await store.forYou();   /* rebuild after feedback-style wipe */
ok(!fy.some((p) => p.placeId === victim.placeId) && !es.some((p) => p.placeId === victim.placeId), "crossed-out card gone after rebuild");
store.recordFeedback((await store.forYou())[0].id, "like", null);  /* like something else */
es = await store.essentials(); fy = await store.forYou();
ok(!fy.some((p) => p.placeId === victim.placeId) && !es.some((p) => p.placeId === victim.placeId), "crossed-out card still hidden after a like triggers rebuild");
store.recordFeedback((await store.essentials())[0]?.id ?? "x", "not_for_me", null);
store.recordFeedback("whatever", "save", null);
es = await store.essentials(); fy = await store.forYou();
ok(!fy.some((p) => p.placeId === victim.placeId), "crossed-out card still hidden after dislike+save");
/* new curation via area change */
store.setSearchArea("area-kora", 2);
es = await store.essentials(); fy = await store.forYou();
ok(!fy.some((p) => p.placeId === victim.placeId) && !es.some((p) => p.placeId === victim.placeId), "crossed-out card never reappears, even in a fresh curation");
ok(store.isHiddenPlace(victim.placeId!), "hidden place recorded permanently");

});
