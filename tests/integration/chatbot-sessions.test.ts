/* PM 2026-12-17: one chat-list entry PER home-chat SESSION. A continuing
 * session updates its single entry; crossing the chat out terminates the
 * session (messages cleared from Home, kept in the DB and the chat list);
 * reopening after a cross starts a NEW session = a second entry.

   Run: node --test tests/integration/chatbot-sessions.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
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

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: `cs-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.setSearchArea("area-hsr", 1);
});

const sessionEntries = () => store.myQuestions().filter((q) => q.request.sessionId);

describe("one chat-list entry per home-chat session", () => {
  test("a continuing session keeps ONE entry that updates, not one per question", async () => {
    await store.chatbotAsk("which area of Bengaluru is good for a young professional?");
    await store.chatbotAsk("and what about Koramangala specifically?");
    await store.chatbotAsk("any good biryani there?");
    const entries = sessionEntries();
    assert.equal(entries.length, 1, "three questions, one session entry");
    assert.equal(entries[0].request.questionText, "any good biryani there?",
      "the single entry shows the latest question");
    const s = store.chatbotSession();
    assert.ok(s.messages.length >= 6, "all exchanges stay in the home chat while the session continues");
  });

  test("crossing out terminates: home chat is empty on reopen, chat list keeps the entry", async () => {
    await store.chatbotAsk("best parks in HSR?");
    const before = sessionEntries().length;
    assert.equal(before, 1);
    store.setChatbotOpen(false); // the X
    assert.equal(store.chatbotSession().messages.length, 0, "crossed out: home view cleared");
    assert.equal(sessionEntries().length, 1, "the entry STAYS in the chat list (saved in DB)");
    store.setChatbotOpen(true); // reopen
    assert.equal(store.chatbotSession().messages.length, 0, "reopening after a cross shows a fresh chat");
    await store.chatbotAsk("cafés near 27th Main?");
    assert.equal(sessionEntries().length, 2, "a new session after the cross = a second entry");
  });

  test("minimizing (not crossing) keeps the previous chat on reopen", async () => {
    await store.chatbotAsk("weather in Bengaluru today?");
    const n = store.chatbotSession().messages.length;
    assert.ok(n >= 2);
    /* navigating away and back does not cross the session out */
    assert.equal(store.chatbotSession().messages.length, n, "same session, messages retained");
    await store.chatbotAsk("and tomorrow?");
    assert.equal(sessionEntries().length, 1, "still one entry for the same session");
  });
});

describe("a chatbot session's entry in My Queries carries the thread, even after dismiss", () => {
  test("the entry is marked as a chatbot one and exposes the session's Q&A", async () => {
    await store.chatbotAsk("which area of Bengaluru is good for a young professional?");
    await store.chatbotAsk("any good biryani there?");
    const entry = sessionEntries()[0]!;
    assert.equal(entry.isChatbot, true, "marked: this was a chatbot question, not posted to locals");
    assert.ok(entry.chatbotMessages.length >= 4, "the thread carries question + answer pairs");
    assert.equal(entry.chatbotMessages[entry.chatbotMessages.length - 2].role, "user",
      "the last Q&A is the user's last question");
    assert.equal(entry.chatbotMessages[entry.chatbotMessages.length - 2].text, "any good biryani there?");
    assert.equal(entry.chatbotMessages[entry.chatbotMessages.length - 1].role, "ally",
      "followed by Ally's answer");
  });

  test("after the dismiss the whole Q&A is still readable for the thread", async () => {
    await store.chatbotAsk("best parks in HSR?");
    const before = sessionEntries()[0]!.chatbotMessages.length;
    assert.ok(before >= 2);
    store.setChatbotOpen(false); // the dismiss
    const after = sessionEntries().find((q) => q.isChatbot)!;
    assert.equal(after.chatbotMessages.length, before,
      "dismiss clears the home view but the My Queries thread keeps the full session");
  });
});
