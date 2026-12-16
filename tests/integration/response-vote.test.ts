/* PM 2026-12-16: a reply in Your Questions can be liked / disliked with
   thumbs (no share). The vote is stored as user -> question -> response ->
   like/dislike + datetime, mirrored to the database, and a LIKE awards the
   replying local a Lantern.

   Run: node --test tests/integration/response-vote.test.ts */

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

const LIST = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/chats/QuestionsList.tsx"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
const PERSIST = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");

async function asNewcomer() {
  const r = auth.createAccount({ email: `rv-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout", passion: "pottery", free_time: "reading" } as never, "");
  store.setSearchArea("area-hsr", 1);
}

/** A question with one local reply; returns { requestId, messageId, helperId }. */
async function questionWithReply() {
  const { request } = await store.createRequest({
    questionText: "best preschool near HSR?", kindOverride: "ask_locals", areaId: "area-hsr",
  });
  store.matchHelpers(request);
  const helper = store.notifiedFor(request.id)[0].helperId;
  const th = store.openThread(request.id, helper);
  store.setActingUser(helper);
  const sent = store.sendMessage(th.id, "Try Little Italy on 100ft road.");
  store.setActingUser(request.userId);
  return { requestId: request.id, messageId: sent.message.id, helperId: helper, threadId: th.id };
}

beforeEach(async () => {
  store.resetStore();
  await asNewcomer();
});

describe("a reply vote is stored as user -> question -> response -> like/dislike + datetime", () => {
  test("liking a reply records the full chain and awards the local a Lantern", async () => {
    const { requestId, messageId, helperId } = await questionWithReply();
    const before = store.lanternsOf(helperId);
    store.recordResponseFeedback(messageId, "like");
    const row = store.db().responseFeedback.find((f) => f.messageId === messageId)!;
    assert.ok(row, "the vote row exists");
    assert.equal(row.userId, store.actingUserId());
    assert.equal(row.requestId, requestId, "question link stored");
    assert.equal(row.action, "like");
    assert.ok(row.at && !Number.isNaN(Date.parse(row.at)), "datetime stored");
    assert.equal(store.responseVoteOf(messageId), "like");
    assert.equal(store.lanternsOf(helperId), before + 1, "a like awards the local a Lantern");
  });

  test("disliking records the vote but awards no Lantern", async () => {
    const { messageId, helperId } = await questionWithReply();
    const before = store.lanternsOf(helperId);
    store.recordResponseFeedback(messageId, "dislike");
    assert.equal(store.responseVoteOf(messageId), "dislike");
    assert.equal(store.lanternsOf(helperId), before, "no Lantern for a dislike");
  });

  test("pressing the same thumb again takes the vote back and reverses the Lantern", async () => {
    const { messageId, helperId } = await questionWithReply();
    store.recordResponseFeedback(messageId, "like");
    const afterLike = store.lanternsOf(helperId);
    store.recordResponseFeedback(messageId, "like");
    assert.equal(store.responseVoteOf(messageId), null, "toggled off");
    assert.equal(store.lanternsOf(helperId), afterLike - 1, "Lantern reversed");
  });

  test("switching like -> dislike keeps one vote and reverses the Lantern", async () => {
    const { messageId, helperId } = await questionWithReply();
    store.recordResponseFeedback(messageId, "like");
    store.recordResponseFeedback(messageId, "dislike");
    const rows = store.db().responseFeedback.filter((f) => f.messageId === messageId);
    assert.equal(rows.length, 1, "one vote per person per reply");
    assert.equal(rows[0].action, "dislike");
    assert.equal(store.lanternsOf(helperId), 0, "the like's Lantern is reversed");
  });

  test("one cannot vote on one's own message", async () => {
    const { requestId, threadId } = await questionWithReply();
    const sent = store.sendMessage(threadId, "my own follow-up");
    store.recordResponseFeedback(sent.message.id, "like");
    assert.equal(store.responseVoteOf(sent.message.id), null);
    assert.ok(!store.db().responseFeedback.some((f) => f.requestId === requestId && f.messageId === sent.message.id));
  });

  test("myQuestions carries each reply's vote for the screen", async () => {
    const { requestId, messageId } = await questionWithReply();
    store.recordResponseFeedback(messageId, "like");
    const q = store.myQuestions().find((x) => x.request.id === requestId)!;
    const msg = q.responses.flatMap((g) => g.messages).find((m) => m.id === messageId)!;
    assert.equal((msg as { vote?: string }).vote, "like");
  });
});

describe("the UI and the database wiring", () => {
  test("the reply count is a neutral pill with a bubble icon - no blue filled circle - and it expands the replies", () => {
    assert.match(LIST, /className="pill pill-neutral"/);
    assert.match(LIST, /onClick=\{\(\) => onToggle\(q\.request\.id\)\}/);
    assert.match(LIST, /aria-expanded=\{open\}/);
    assert.ok(!/background: "var\(--accent/.test(LIST), "no filled blue circle on the count");
    assert.match(LIST, /\{open && \(/, "replies render only when expanded");
  });

  test("each reply shows who, when, what, and thumbs - no share", () => {
    assert.match(LIST, /function ResponseVote\(/);
    assert.match(LIST, /name="action" value="like"/);
    assert.match(LIST, /name="action" value="dislike"/);
    assert.ok(!/Share/.test(LIST), "no share on responses");
    assert.match(LIST, /<ResponseVote messageId=\{m\.id\} threadId=\{g\.threadId\} initial=\{m\.vote \?\? null\} \/>/);
  });

  test("the action and the persistence exist", () => {
    const block = ACTIONS.split(/export async function /).find((b) => b.startsWith("responseFeedbackAction"))!;
    assert.ok(block, "responseFeedbackAction exists");
    assert.match(block, /store\.recordResponseFeedback\(messageId, action\)/);
    assert.match(block, /revalidatePath\("\/chats"\)/);
    assert.match(PERSIST, /export async function persistResponseFeedback\(/);
    assert.match(PERSIST, /sbInsert\("response_feedback"/);
    assert.match(PERSIST, /export async function persistResponseFeedbackRemoval\(/);
  });
});
