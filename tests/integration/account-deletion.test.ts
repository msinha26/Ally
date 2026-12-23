/* PM 2026-12-17, constitutional: "Delete my account" must actually delete
 *  the account and ALL its references, and capture the deletion date-time in
 *  the database. Plus: "(optional)" sits NEXT to "Where?", not below it.

   Run: node --test tests/integration/account-deletion.test.ts */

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

const ROOT = join(import.meta.dirname, "..", "..");
const STORE = readFileSync(join(ROOT, "src/frontend/lib/store.ts"), "utf8");
const PERSIST = readFileSync(join(ROOT, "src/frontend/lib/persist.ts"), "utf8");
const ACTIONS = readFileSync(join(ROOT, "src/frontend/lib/actions.ts"), "utf8");
const SETTINGS = readFileSync(join(ROOT, "src/frontend/app/(app)/settings/page.tsx"), "utf8");
const SCHEMA = readFileSync(join(ROOT, "supabase/schema.sql"), "utf8");
const FORM = readFileSync(join(ROOT, "src/frontend/app/(app)/chats/new/CreateChatForm.tsx"), "utf8");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: `del-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.setSearchArea("area-hsr", 1);
});

describe("delete my account really deletes", () => {
  test("account, session and every reference are gone; a deletion timestamp is returned", async () => {
    const uid = store.actingUserId();
    auth.startSession(store.db().accounts.find((a) => a.userId === uid)!.id);
    const { request } = await store.createRequest({ questionText: "best biryani near me?" });
    await store.essentials();
    store.recordFeedback(request.picks[0]?.id ?? "pk-x-0", "like", null);
    await store.chatbotAsk("hi");
    store.addCustomPlanStep("My task", null, "home");

    const at = store.deleteAccount(uid);
    assert.ok(!Number.isNaN(Date.parse(at)), "deletion date-time captured");
    const d = store.db();
    assert.ok(!d.users.some((u) => u.id === uid), "user row gone");
    assert.ok(!d.accounts.some((a) => a.userId === uid), "account gone");
    assert.ok(!d.sessions.length || !d.sessions.some((s) => d.accounts.some((a) => a.id === s.accountId && a.userId === uid)), "sessions gone");
    assert.ok(!d.requests.some((r) => r.userId === uid), "requests gone");
    assert.ok(!d.planSteps.some((s) => s.userId === uid), "plan steps gone");
    assert.ok(!d.chatbot[uid], "chatbot gone");
    assert.ok(!d.feedback.length || d.feedback.every((f) => !f.pickId.includes(request.id)), "feedback gone");
    assert.ok(!d.onboardingAnswers[uid]);
  });

  test("the action wires it: store delete + DB capture + session ended + redirect", () => {
    /* PM 2026-12-20 review: the action takes the form now, because it
       CONFIRMS before it deletes. One tap used to erase the account and
       everything in it - the most destructive action in the app, and the
       only one with no second step. The tick is `required` so the browser
       blocks it, and checked server-side because a form can be posted
       without ever being rendered. */
    assert.match(ACTIONS, /export async function deleteAccountAction\(formData: FormData\)/);
    assert.match(ACTIONS, /formData\.get\("confirm"\) \?\? ""\) !== "yes"\) return;/);
    assert.match(ACTIONS, /store\.deleteAccount\(account\.userId\)/);
    assert.match(ACTIONS, /persist\.persistAccountDeletion\(account\.userId, at\)/);
    assert.match(ACTIONS, /await clearSessionCookie\(\)/);
    assert.match(SETTINGS, /<form action=\{deleteAccountAction\}/);
    assert.match(SETTINGS, /<input type="checkbox" name="confirm" value="yes" required/);
    assert.match(SETTINGS, /Delete my account/);
  });

  test("the DB capture: account_deletions row + users.deleted_at + reference tables cleared", () => {
    assert.match(PERSIST, /export async function persistAccountDeletion\(/);
    assert.match(PERSIST, /sbInsert\("account_deletions"/);
    assert.match(PERSIST, /sbUpdate\("users", `id=eq\.\$\{mirrorUuid\(userId\)\}`, \{ deleted_at: deletedAt \}\)/);
    assert.match(PERSIST, /sbDelete\(t, `user_id=eq\.\$\{uid\}`\)/);
    assert.match(SCHEMA, /create table if not exists account_deletions \(/);
    assert.match(SCHEMA, /alter table users add column if not exists deleted_at timestamptz/);
    assert.match(SCHEMA, /alter table account_deletions enable row level security/);
  });
});

describe("(optional) sits next to Where?", () => {
  /* PM 2026-12-21: the Find Company screen was restyled to the .fc- scope,
     so the inline "(optional)" now carries .fc-label-opt instead of .muted
     plus an inline fontWeight. The INTENT of this pin is unchanged and is
     what is checked: "Where?" and "(optional)" sit inside ONE inline span,
     so the flex-column label cannot wrap "(optional)" below "Where?". */
  test("one inline span - the flex-column label cannot wrap it below", () => {
    assert.match(FORM, /<span className="fc-label">\s*Where\? <span className="fc-label-opt">\(optional\)<\/span>\s*<\/span>/);
  });
});
