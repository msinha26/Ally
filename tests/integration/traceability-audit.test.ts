/* CONSTITUTIONAL AUDIT (PM 2026-12-16): everything must be traceable in the
   database - session created on this date, user logged in, area searched,
   curation displayed, likes/dislikes/bookmarks with date-time, response
   votes. This file pins the persistence wiring for each link of the chain
   and runs one full journey end to end.

   Run: node --test tests/integration/traceability-audit.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as integ from "../../src/frontend/lib/integrations/index.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";

process.env.ALLY_DEMO_LOCALS = "1";
integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

const STORE = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
const AUTH = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/auth.ts"), "utf8");
const PERSIST = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");

async function asNewcomer() {
  const r = auth.createAccount({ email: `audit-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.setSearchArea("area-hsr", 1);
}

beforeEach(async () => {
  store.resetStore();
  await asNewcomer();
});

describe("the persistence wiring for every link of the trace", () => {
  test("session created on login is stored with its date-time", () => {
    assert.match(AUTH, /persist\.mirror\(\(\) => persist\.persistSession\(account\.userId, token, createdAt, accountId\)\)/);
    assert.match(PERSIST, /export async function persistSession\(/);
    assert.match(PERSIST, /sbInsert\("sessions"/);
  });

  test("every 'where' gesture - dropdown, landmark, position - is stored", () => {
    const calls = STORE.match(/persist\.persistSearchEvent\(/g) ?? [];
    assert.equal(calls.length, 3, "setSearchArea, setSearchFromLandmark, setSearchFromPosition all persist");
    assert.match(PERSIST, /export async function persistSearchEvent\(/);
    assert.match(PERSIST, /sbInsert\("search_events"/);
  });

  test("the curation displayed on Home is stored (request + picks)", () => {
    const calls = STORE.match(/persist\.persistCuration\(req, req\.picks\)/g) ?? [];
    assert.equal(calls.length, 2, "both home rails (essentials and for-you) persist their curation");
    assert.match(PERSIST, /export async function persistCuration\(/);
    assert.match(PERSIST, /sbUpsert\("picks"/);
  });

  test("likes, dislikes, bookmarks and response votes are stored with date-time", () => {
    assert.match(PERSIST, /sbInsert\("pick_feedback"/);
    assert.match(PERSIST, /sbInsert\("saved_picks"|persistSavedPick/);
    assert.match(PERSIST, /sbInsert\("response_feedback"/);
    assert.match(ACTIONS, /responseFeedbackAction/);
  });
});

describe("one full journey, end to end, every link timestamped", () => {
  test("login -> search area -> curation -> like/dislike/bookmark", async () => {
    /* 1. session */
    const acc = store.db().accounts.find((a) => a.userId === store.actingUserId())!;
    const token = auth.startSession(acc.id);
    const session = store.db().sessions.find((s) => s.token === token)!;
    assert.ok(session && !Number.isNaN(Date.parse(session.createdAt)), "session stored with createdAt");

    /* 2. search origin */
    store.setSearchArea("area-hsr", 2);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.searchAreaId(), "area-hsr");

    /* 3. curation displayed */
    const picks = await store.forYou();
    assert.ok(picks.length > 0, "a curation was built for the area");

    /* 4. feedback on it, each with its own timestamp */
    store.recordFeedback(picks[0].id, "like", null);
    store.recordFeedback(picks[1].id, "not_for_me", "too_far");
    store.recordFeedback(picks[2].id, "save", null);
    const fb = store.feedbackForTests();
    assert.equal(fb.length, 3);
    for (const f of fb) assert.ok(!Number.isNaN(Date.parse(f.at)), "every feedback row carries its date-time");
    assert.equal(store.isLiked(picks[0].id), true);
    assert.equal(store.isDisliked(picks[1].id), true);
    assert.equal(store.isSavedPick(picks[2].id), true);
  });
});

describe("questions and the home chatbot are persisted with date-times", () => {
  const PERSIST_SRC = PERSIST;

  test("every asked question is stored at creation time", () => {
    assert.match(STORE, /db\(\)\.requests\.unshift\(req\);\s*\n\s*\/\* Constitutional audit[\s\S]*?persist\.persistRequest\(req\)/);
    assert.match(PERSIST_SRC, /export async function persistRequest\(/);
    assert.match(PERSIST_SRC, /sbUpsert\("requests", \[requestRow\(req\)\], "id"\)/);
    assert.match(PERSIST_SRC, /created_at: req\.createdAt \?\? nowIso\(\)/,
      "the question's own creation date-time, not the mirror's");
  });

  test("the chatbot session start and every exchange are stored", () => {
    assert.match(PERSIST_SRC, /export async function persistChatbotSession\(/);
    assert.match(PERSIST_SRC, /sbUpsert\("chatbot_sessions"/);
    assert.match(PERSIST_SRC, /export async function persistChatbotMessage\(/);
    assert.match(PERSIST_SRC, /sbInsert\("chatbot_messages"/);
    assert.match(STORE, /persist\.persistChatbotSession\(uid, nowIso\(\)\)/);
    assert.match(STORE, /persist\.persistChatbotMessage\(uid, msg\)/);
  });

  test("behaviour: asking a question records it with createdAt", async () => {
    const { request } = await store.createRequest({ questionText: "best biryani within 5 km?" });
    assert.ok(!Number.isNaN(Date.parse(request.createdAt)), "createdAt is a real date-time");
    assert.ok(store.db().requests.some((r) => r.id === request.id));
  });

  test("behaviour: a chatbot exchange is timestamped per message", async () => {
    await store.chatbotAsk("which area of Bengaluru is good for a young professional?");
    const s = store.chatbotSession();
    assert.ok(s.messages.length >= 2, "question and answer both stored");
    for (const m of s.messages) assert.ok(!Number.isNaN(Date.parse(m.at)), "each message has a date-time");
  });
});

describe("2026-12-23: auth persists to Supabase so production sign-up/login work across lambdas", () => {
  const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
  test("accounts and confirm_tokens tables exist; sessions carry account_id", () => {
    assert.match(SCHEMA, /create table if not exists accounts \(/);
    assert.match(SCHEMA, /create table if not exists confirm_tokens \(/);
    assert.match(SCHEMA, /alter table sessions add column if not exists account_id text/);
  });
  test("auth mutations write through to Supabase and hydrate on the entry points", () => {
    assert.match(AUTH, /persist\.mirror\(\(\) => persist\.persistAccount\(account\)\)/);
    assert.match(AUTH, /persist\.mirror\(\(\) => persist\.persistConfirmToken\(row\)\)/);
    assert.match(AUTH, /export async function hydrateAuth\(force = false\)/);
    const actions = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");
    assert.ok((actions.match(/await auth\.hydrateAuth\(true\)/g) ?? []).length >= 3, "signup, login and resend all force-refresh");
    const confirmRoute = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "signup", "confirm", "route.ts"), "utf8");
    assert.match(confirmRoute, /await hydrateAuth\(true\)/);
    const session = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "session.ts"), "utf8");
    assert.match(session, /sessionAccountHydrated/);
  });
});

describe("2026-12-23: production sign-up bypasses the email-link screen", () => {
  test("signupAction confirms directly and redirects to /onboarding in production; dev keeps /signup/sent", () => {
    const actions = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");
    const signup = actions.slice(actions.indexOf("export async function signupAction"));
    assert.match(signup, /process\.env\.NODE_ENV === "production"/, "production bypass present");
    assert.match(signup, /auth\.confirmAccountById\(account\.id\)/, "existing (taken) accounts are confirmed directly too");
    assert.match(signup, /auth\.confirmAccount\(result\.token\)/, "backend confirm path is reused, not removed");
    assert.match(signup, /redirect\("\/onboarding"\)/, "lands on the first onboarding screen");
    assert.ok(signup.indexOf('redirect(`/signup/sent?to=') > signup.indexOf('redirect("/onboarding")'), "dev still falls through to /signup/sent");
    const sentPage = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "signup", "sent", "page.tsx"), "utf8");
    assert.ok(sentPage.includes("Check your email"), "the email-link screen itself is not removed");
  });
});

describe("2026-12-24: onboarding/profiles are per-email and never overlap (constitutional)", () => {
  test("drafts are keyed by user_id in Supabase and hydrated only for the acting account", () => {
    const schema = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
    assert.match(schema, /create table if not exists onboarding_drafts \(\n  user_id uuid primary key references users\(id\)/);
    const persist = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"), "utf8");
    assert.match(persist, /export async function persistOnboardingDraft\(userId: string/);
    assert.match(persist, /user_id: mirrorUuid\(userId\)/, "draft row keyed by this user's uuid only");
    assert.match(persist, /export async function fetchOnboardingDraft\(userId: string\)/);
    assert.match(persist, /user_id=eq\.\$\{encodeURIComponent\(mirrorUuid\(userId\)\)\}/, "read scoped to the same user");
    const route = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "onboarding", "draft", "route.ts"), "utf8");
    assert.match(route, /fetchOnboardingDraft\(account\.userId\)/, "GET hydrates only the signed-in account's draft");
    const store = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    assert.match(store, /db\(\)\.onboardingDrafts\[userId\] = draft/, "in-process drafts are per-userId");
    const session = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "session.ts"), "utf8");
    assert.match(session, /store\.setActingUser\(account\.userId\)/, "every request points the store at the session's own account");
    assert.match(session, /fetchProfileConfirmedAtStrict\(account\.userId\)/, "the gate read is strict+retried (PM 2026-12-24)");
  });
});

describe("2026-12-24: production bypasses the email-link screen for Google sign-up too, and bookmarks persist on cold lambdas", () => {
  test("google callback: production confirms via Google and redirects to /onboarding; dev keeps /signup/sent", () => {
    const cb = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "auth", "google", "callback", "route.ts"), "utf8");
    assert.match(cb, /await auth\.hydrateAuth\(true\)/, "callback hydrates auth like every entry point");
    assert.match(cb, /process\.env\.NODE_ENV === "production"/);
    assert.match(cb, /auth\.confirmViaGoogle\(created\.account\.id\)/);
    assert.match(cb, /NextResponse\.redirect\(new URL\("\/onboarding", request\.url\)\)/);
    assert.ok(cb.indexOf('`/signup/sent?to=') > cb.indexOf('"/onboarding"'), "dev still falls through to /signup/sent");
  });
  test("bookmarks pressed on a cold lambda still reach saved_picks (no owning-request gate)", () => {
    const store = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    assert.ok(!/if \(!owning\) return;/.test(store), "the owning gate that dropped cold-lambda mirrors is gone");
    assert.match(store, /const effOwning = owning \?\? null;/);
    assert.match(store, /persistSavedPick\(uid, pickRow, effOwning, at\)/);
    const persist = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"), "utf8");
    assert.match(persist, /if \(request\) \{\n    await sbUpsert\("requests"/, "parent upserts skipped only when the request row is not in this process");
    assert.match(persist, /await sbUpsert\("saved_picks"/, "the bookmark row itself is always written");
  });
});
