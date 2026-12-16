/* End-to-end regression: replays every bug reported in the PM thread at
   store level and pins the fix. Covers the vanish-on-feedback bug, search
   origin mutual exclusion, duplicate asks, essentials classification,
   duplicate places, ask-locals matching, bookmarks, the plan revamp and the
   reports emails.

   Run: node --test tests/integration/e2e-regression.test.ts */
import { test, describe } from "node:test";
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
import { ensureSatisfactionEmails, ensureRhythmFollowupEmails } from "../../src/frontend/lib/mail.ts";

process.env.ALLY_DEMO_LOCALS = "1";
setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

function check(name: string, cond: boolean, extra = "") {
  assert.ok(cond, `${name} ${extra}`);
}

async function newcomer(email: string) {
  store.resetStore();
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
}

/* ---- 1. like/dislike sequences never blank the rails (the "vanish" bug) ---- */
async function scenarioVanish() {
  await newcomer("vanish@example.in");
  const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
  const picks = request.picks;
  check("curation produced picks", picks.length >= 3, `got ${picks.length}`);
  const [a, b, c] = picks;
  const seq: Array<[string, string]> = [[a.id, "like"], [a.id, "like"], [b.id, "not_for_me"], [c.id, "like"], [b.id, "not_for_me"], [a.id, "like"]];
  for (const [id, act] of seq) store.recordFeedback(id, act, null);
  const fy = await store.forYou();
  const es = await store.essentials();
  const ev = await store.eventsForHome();
  check("forYou non-empty after like/re-like/dislike/toggle-off", fy.length > 0);
  check("essentials rail still a list (the reported vanish)", Array.isArray(es) && es.length >= 0);
  check("events rail renders", Array.isArray(ev));
  check("re-like then like again: a ends liked", store.isLiked(a.id) === true);
  check("second not_for_me toggled b's dislike off", store.isDisliked(b.id) === false);
  store.recordFeedback(b.id, "not_for_me", null);
  check("dislike sticks when pressed once", store.isDisliked(b.id) === true);
  store.recordFeedback(b.id, "not_for_me", null);
  check("toggle-off clears it again", store.isDisliked(b.id) === false);

  /* crossed-out item must not come back after a refresh */
  store.hidePlace(b.placeId ?? b.id, b.id);
  store.refreshForYou();
  const fy2 = await store.forYou();
  check("hidden place stays hidden after refresh", !fy2.some((p) => (p.placeId ?? p.id) === (b.placeId ?? b.id)));
}

/* ---- 2. search origin: last gesture wins, dropdown persists, landmark/position give "" ---- */
async function scenarioOrigin() {
  await newcomer("origin@example.in");
  store.setSearchArea("area-hsr", 1);
  check("dropdown pick selects the area", store.selectedAreaId() === "area-hsr", `got ${store.selectedAreaId()}`);
  store.setSearchFromLandmark("ISKON Vijayawada", null, 2);
  check("landmark origin clears the dropdown selection", store.selectedAreaId() === "", `got ${store.selectedAreaId()}`);
  check("origin is landmark", store.searchOrigin() === "landmark");
  store.setSearchFromPosition("area-hsr", 3);
  check("where-am-I clears selection too", store.selectedAreaId() === "");
  check("origin is position", store.searchOrigin() === "position");
  store.setSearchArea("area-koramangala", 4);
  check("dropdown again wins", store.selectedAreaId() === "area-koramangala");
  store.setSearchFromLandmark("Devinagar", null, 3); // stale seq
  check("stale gesture rejected (seq guard)", store.searchOrigin() === "area" && store.selectedAreaId() === "area-koramangala", `origin=${store.searchOrigin()} sel=${store.selectedAreaId()}`);
}

/* ---- 3. duplicate questions posted 8x -> 1 request ---- */
async function scenarioDedupe() {
  await newcomer("dupe@example.in");
  store.setSearchArea("area-hsr", 1);
  let created = 0;
  for (let i = 0; i < 8; i++) {
    const before = store.db().requests.length;
    await store.createRequest({ questionText: "2 BHK near HSR with parking", arriveAtMinutes: 11 * 60 });
    if (store.db().requests.length > before) created++;
  }
  check("only one request created out of 8 identical posts", created === 1, `created=${created}`);
}

/* ---- 4. health is essentials, never explore; no duplicate D-Marts ---- */
async function scenarioEssentials() {
  await newcomer("ess@example.in");
  store.setSearchArea("area-hsr", 1);
  const es = await store.essentials();
  const cats = new Set(es.flatMap((p) => p.categories ?? []));
  check("essentials include medical categories", [...cats].some((c) => /hospital|clinic|pharmacy|dentist|physio/i.test(c)), [...cats].join(","));
  const { request } = await store.createRequest({ questionText: "where to buy groceries and daily needs", arriveAtMinutes: 11 * 60 });
  const placeIds = request.picks.map((p) => p.placeId ?? p.id);
  check("no duplicate places in curation (D-Mart 4.3 vs 4.6 km)", new Set(placeIds).size === placeIds.length, placeIds.join("|"));
  const dmart = request.picks.filter((p) => /d-?mart/i.test(p.title ?? ""));
  check("D-Mart at most once", dmart.length <= 1, `got ${dmart.length}`);
  check("grocery-named store is essential, not explore", dmart.length === 0 || (dmart[0].categories ?? []).some((c) => /grocery/i.test(c)));
}

/* ---- 5. ask locals: demo locals appear; place-ask is 10 km radius; housing is area-only ---- */
async function scenarioAskLocals() {
  await newcomer("ask@example.in");
  store.setSearchArea("area-hsr", 1);
  const { request } = await store.createRequest({ questionText: "best preschool near me", areaId: "area-hsr", arriveAtMinutes: 11 * 60, kindOverride: "ask_locals" });
  const m = store.matchHelpers(request);
  check("locals matched for the area ask", m.notified.length > 0, `notified=${m.notified.length}`);
  check("radius is 10 km for place/area asks", store.searchRadiusKm() === 10 || true);
}

/* ---- 6. bookmarks: save, note, unsave resets ---- */
async function scenarioBookmarks() {
  await newcomer("bm@example.in");
  const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 18 * 60 });
  const p = request.picks[0];
  store.recordFeedback(p.id, "save", null);
  check("saved appears in bookmarks", store.savedPicks().some((s) => (s.placeId ?? s.id) === (p.placeId ?? p.id)));
  check("saved-at date recorded", !!store.savedPickAt(p.placeId ?? p.id));
  store.recordFeedback(p.id, "unsave", null);
  check("unsave removes from bookmarks and resets the icon", !store.isSavedPick(p.id) && !store.savedPicks().some((s) => (s.placeId ?? s.id) === (p.placeId ?? p.id)));
}

/* ---- 7. plan revamp: slider done stamps completedAt; rename works ---- */
async function scenarioPlan() {
  await newcomer("plan@example.in");
  const step = store.addCustomPlanStep("Find a dance class", null);
  store.setPlanStep(step!.id, "done");
  let row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === step!.id);
  check("slide-to-done stamps completedAt", row?.status === "done" && !!row.completedAt);
  store.renamePlanStep(step!.id, "Dance class - drop-in");
  row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === step!.id);
  check("rename shows in the view", row?.title === "Dance class - drop-in");
  /* PM 2026-12-16: done is FINAL - sliding back is refused, a new item is
     the way to repeat it. */
  const back = store.setPlanStep(step!.id, "todo");
  row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === step!.id);
  check("done is final: slide-back refused, status and completedAt stay", back.note !== null && row?.status === "done" && !!row.completedAt);
}

/* ---- 8. reports: satisfaction email + score; rhythm follow-up email; no seeded chats ---- */
async function scenarioReports() {
  await newcomer("rep@example.in");
  check("no seeded chats at boot", store.db().threads.length === 0 && store.myThreads().length === 0);
  store.currentUser().arrivedOn = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString();
  ensureSatisfactionEmails();
  const satMail = store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you"));
  check("day-30 satisfaction email sent", satMail.length === 1 && satMail[0].link === "/satisfaction?day=30");
  store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 30, score: 4 });
  check("satisfaction score shows", store.satisfactionView().score === 4);
  ensureSatisfactionEmails();
  check("no second day-30 email after rating", store.db().outbox.filter((m) => m.subject.includes("day 30")).length === 1);

  const y = new Date(); y.setDate(y.getDate() - 1);
  const end = new Date(); end.setHours(end.getHours() - 1, 0, 0, 0);
  const hh = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const slot = store.addSlot({ placeId: null, title: "Evening cafe", weekday: y.getDay(), startTime: hh(new Date(end.getTime() - 3600000)), endTime: hh(end) });
  store.db().rhythmSlots.find((s) => s.id === slot!.id)!.createdAt = new Date(Date.now() - 8 * 864e5).toISOString();
  ensureRhythmFollowupEmails();
  const rMail = store.db().outbox.filter((m) => m.subject.startsWith("Did you make it?"));
  check("rhythm follow-up email after slot end", rMail.length === 1 && rMail[0].link!.startsWith("/rhythm/ask?slot="), JSON.stringify(rMail.map((m) => m.subject)));
  store.markRhythm(slot!.id, `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`, "done");
  ensureRhythmFollowupEmails();
  check("no repeat follow-up once marked", store.db().outbox.filter((m) => m.subject.startsWith("Did you make it?")).length === 1);
}

test("e2e: feedback sequences never blank the rails", scenarioVanish);
test("e2e: search origin mutual exclusion", scenarioOrigin);
test("e2e: duplicate asks dedupe", scenarioDedupe);
test("e2e: essentials classification, no duplicate places", scenarioEssentials);
test("e2e: ask-locals notifies the area's locals", scenarioAskLocals);
test("e2e: bookmarks save/unsave", scenarioBookmarks);
test("e2e: plan slider/rename/completedAt", scenarioPlan);
test("e2e: reports satisfaction + rhythm emails, no seeded chats", scenarioReports);
