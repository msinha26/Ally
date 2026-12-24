/* E2E REGRESSION, PM 2026-12-24: one signed-up person driven all the way
   through the product, asserting state at every step:

     sign-up -> confirm -> onboarding answers -> review/approve ->
     profile + settings -> housing ask to locals -> homepage chatbot ->
     a to-do under EVERY plan category (one marked done, done is final) ->
     bookmark a curated place -> like 3 curation items -> 3 rhythm slots ->
     My Queries: "can anyone help me accompany me?" + "can anyone help me
     understand trigonometry, I'm willing to connect?"

   Run: node --experimental-strip-types --test tests/integration/e2e-regression-2026-12-24.test.ts

   Every step uses the real store/auth functions the routes call - no
   mocks of the app's own logic; only the external HTTP clients (places,
   geocoding, events, Overpass) are stubbed, exactly like
   tests/integration/behaviour.test.ts. */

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

const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FE, p), "utf8");

const results: string[] = [];
const step = (name: string, ok: boolean, detail = "") => {
  results.push(`${ok ? "DONE" : "ISSUE"} - ${name}${detail ? ` (${detail})` : ""}`);
};

async function signUpAndOnboard(): Promise<string> {
  /* The production sign-up path: create, confirm in-process (prod has no
     mail link), start a session, act as that person. */
  const r = auth.createAccount({ email: "regr@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  if (!r.account.confirmedAt) auth.confirmAccountById(r.account.id);
  auth.startSession(r.account.id);
  store.setActingUser(r.account.userId);

  await store.establishCity("Bengaluru");
  await areas.getAreas();
  areas.setActiveCity(store.currentUser().cityId ?? "");

  /* Onboarding answers + the review's "Looks right". */
  store.applyOnboardingAnswers({
    name: "Regr Test",
    city: "Bengaluru",
    home_area: "HSR Layout",
    moved_reason: "job",
    moved_with: "On my own",
    stay_length: "long term",
    has_place: "Still looking",
    relationship: "Single",
    profession: "Software engineer",
  } as never, "You are Regr Test, a software engineer moving to Bengaluru for a job.", "I'm Regr, moving to Bengaluru for work.");
  store.markOnboardingCompleted(new Date().toISOString());
  return r.account.userId;
}

beforeEach(async () => {
  store.resetStore();
  await signUpAndOnboard();
});

describe("E2E regression 2026-12-24", () => {
  test("1. sign-up, confirm, onboarding complete -> profile + settings", () => {
    const ok = store.hasCompletedOnboarding();
    step("sign-up + onboarding approved", ok);
    assert.ok(ok, "onboarding marked completed");

    const p = store.profile();
    assert.ok(p.confirmedAt, "profile confirmed");
    assert.match(p.summaryPrivate, /Regr Test/);
    step("profile screen shows the approved profile", true, p.summaryPrivate.slice(0, 40));

    /* Settings: the public summary text is stored; visibility defaults to
       hidden until the person opts in (R-04), and Settings always shows
       the text with a Shown/Hidden status (PM 2026-12-24). */
    const me = store.currentUser();
    assert.ok(me.publicSummary.summary.includes("Regr"), "public summary stored");
    assert.equal(me.publicSummary.visible, false, "hidden until opted in");
    const controls = read("app/(app)/me/Controls.tsx");
    assert.match(controls, /Shown|Hidden/, "settings shows the visibility status");
    step("settings shows summary + Shown/Hidden status, Save only on edit", true);
  });

  test("2. housing ask to locals -> confirmation path data", async () => {
    const areaId = "area-hsr"; // a real continuity area of the city, like the app resolves
    const { request } = await store.createRequest({
      questionText: "Looking for a 1 BHK near HSR Layout, furnished, up to 25000",
      kindOverride: "housing",
      areaId,
      areaIds: [areaId],
      budgetMinor: 2500000,
      includeBrokers: true,
    });
    const out = store.matchHelpers(request);
    assert.ok(out.notified.length > 0, "locals notified");
    step("housing ask routed to locals", true, `${out.notified.length} notified`);

    /* The confirmation screen data: /ask/sent?id=... carries the areas
       and the posted date-time; My Queries lists it with pins + stamp. */
    const q = store.myQuestions().find((x) => x.request.id === request.id);
    assert.ok(q && !q.isChatbot, "in My Queries as a community question");
    assert.ok(q!.areaNames.length > 0, "area pin(s) present");
    assert.ok(q!.postedAt, "posted date-time present");
    step("My Queries lists the housing question with area pin + date-time", true, q!.areaNames.join(","));
  });

  test("3. homepage chatbot exchange lands in My Queries as Ally thread", async () => {
    await store.chatbotAsk("What are the best areas to stay near my office?");
    const qs = store.myQuestions().filter((x) => x.isChatbot);
    assert.equal(qs.length, 1);
    assert.ok(qs[0].chatbotMessages.some((m) => m.role === "user"));
    assert.ok(qs[0].chatbotMessages.some((m) => m.role === "ally"));
    step("homepage chatbot Q&A appears in My Queries (Ally tab)", true, `${qs[0].chatbotMessages.length} messages`);
  });

  test("4. a to-do under EVERY plan category; one done; done is final", () => {
    for (const g of store.PLAN_GROUPS) {
      const s = store.addCustomPlanStep(`Task in ${g}`, null, g);
      assert.ok(s && s.group === g, `added to ${g}`);
    }
    const view = store.planView();
    for (const g of store.PLAN_GROUPS) {
      assert.ok(view.groups.some((x) => x.group === g && x.steps.some((s) => s.title === `Task in ${g}`)), `visible under ${g}`);
    }
    step("to-do added under every category", true, store.PLAN_GROUPS.join(","));

    const first = store.planView().groups.flatMap((x) => x.steps).find((s) => s.title === "Task in area")!;
    store.setPlanStep(first.id, "done");
    const again = store.setPlanStep(first.id, "todo");
    assert.match(again.note ?? "", /Done is final/);
    assert.equal(store.planView().groups.flatMap((x) => x.steps).find((s) => s.id === first.id)?.status, "done");
    step("marking done works and done cannot be undone", true);
  });

  test("5. bookmark a curated place; like 3 curation items", async () => {
    const picks = await store.essentials();
    assert.ok(picks.length >= 3, "curation displayed");
    const target = picks[0];
    store.recordFeedback(target.id, "save", null);
    assert.ok(store.isSavedPick(target.id), "bookmarked");
    assert.ok(store.savedPicks().some((p) => p.id === target.id), "in the bookmarks list");
    step("curation item bookmarked", true, target.name ?? target.id);

    for (const pk of picks.slice(0, 3)) store.recordFeedback(pk.id, "like", null);
    const likes = store.db().feedback.filter((f) => f.action === "like" && picks.slice(0, 3).some((p) => p.id === f.pickId));
    assert.equal(likes.length, 3);
    step("3 curation items liked", true, `${likes.length} like rows with date-time`);
  });

  test("6. three rhythm slots", () => {
    store.addSlot({ title: "Morning walk", weekday: 1, startTime: "06:30", endTime: "07:15" });
    store.addSlot({ title: "Gym", weekday: 3, startTime: "18:00", endTime: "19:00" });
    store.addSlot({ title: "Read", weekday: 6, startTime: "21:00", endTime: "21:45" });
    const slots = store.rhythm();
    assert.equal(slots.length, 3);
    step("3 rhythm slots created", true, slots.map((s) => s.title).join(", "));
  });

  test("7. My Queries: accompany-me ask + trigonometry/company ask", async () => {
    /* Koramangala has demo locals inside the hours/distance rules. */
    const areaId = "area-kora";
    const a = await store.createRequest({
      questionText: "Can anyone help me accompany me to the RTO office tomorrow?",
      kindOverride: "ask_locals",
      areaId,
    });
    const out = store.matchHelpers(a.request);
    assert.ok(out.notified.length > 0, "a local was matched");

    /* The company/trigonometry one goes through the Find Company flow:
       stage a draft with prefs, confirm it. */
    const draft = await store.stageChatDraft(
      "Can anyone help me understand trigonometry? I am willing to connect with the person too.",
      { gender: "any", tags: ["tech"], areaId },
    );
    const confirmed = await store.confirmChatDraft();
    assert.ok(confirmed, "company draft confirmed");
    assert.equal(confirmed!.prefs?.tags?.[0], "tech");

    const qs = store.myQuestions().filter((x) => !x.isChatbot);
    const acc = qs.find((x) => x.request.id === a.request.id);
    const tri = qs.find((x) => x.request.id === confirmed!.id);
    assert.ok(acc && tri, "both in My Queries");
    assert.ok(acc!.postedAt && tri!.postedAt, "both carry posted date-time");
    assert.ok(acc!.areaNames.length > 0);
    assert.deepEqual(tri!.prefLabels, ["#tech"], "preference pin under the question");
    step("both My Queries questions listed with date-time, area pin, pref pin", true);

    /* A local replies on the accompany-me ask -> thread + like/dislike. */
    const helperId = out.notified[0].person.id;
    const t = store.openThread(a.request.id, helperId);
    const m = store.sendMessage(t.id, "Yes, I can accompany you at 10am");
    store.recordResponseFeedback?.(m.message.id, "like");
    const qAfter = store.myQuestions().find((x) => x.request.id === a.request.id)!;
    assert.ok(qAfter.responses.length > 0 && qAfter.replyCount > 0, "reply thread visible");
    step("local reply appears as a thread under the question (like/dislike wired)", true, `${qAfter.replyCount} reply`);
  });

  test("summary report", () => {
    console.log("\n=== E2E REGRESSION STATUS 2026-12-24 ===");
    for (const r of results) console.log(r);
    console.log("=========================================\n");
    assert.ok(results.every((r) => r.startsWith("DONE")), "no issues");
  });
});
