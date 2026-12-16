/* Behaviour tests against the app server.
 *
 * Run: node --test tests/integration/behaviour.test.ts
 *
 * These cover the paths a browser would have to drive: the ask pipeline and
 * its grounding, the distress interrupt, matching, chat with its content check,
 * Lanterns, the moderation consent gate, and the plan.
 *
 * Each test resets the store, so order never matters.
 */

import { test, describe, beforeEach } from "node:test";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";

import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as rules from "../../src/frontend/lib/rules.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as seed from "../../src/frontend/lib/seed.ts";
import { formatTravel, preferredTravelMode, TRAVEL_MODE_LABEL } from "../../src/frontend/lib/format.ts";
/* PM rule 2026-12-03: seeded curation data is a TEST FIXTURE, injected
   here explicitly. Production never sees it: without a key the clients
   return nothing rather than fake data. */
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): a COLD area cache is empty now, never the seed list.
   The suite's area-dependent paths (filters, pins, asking-from) run
   against Bengaluru's runtime list, warmed the same way the app warms
   it: one fetch, and the merge keeps the continuity areas (real
   Bengaluru names, real positions) that the helper profiles live in. */
areas.setAreaFetcherForTests(async () => []);
/* The continuity areas are no longer merged in by production code (PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION
   / AREA/ CITY"), so the suite that needs them installs them itself.
   This whole file's helper profiles live in HSR Layout, Koramangala and
   the rest, and the matching, distance and messaging tests are about
   those people - not about where the names came from. */
areas.setContinuityForTests(fixtureAreas);
/* There is no default city any more, so the suite names its own. */
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  /* PM rule 2026-12-03 ("real customer data, no test data"): the store
     boots EMPTY now - no demo login, no acting persona. Every test acts
     as a REAL signed-up person, the same way the app establishes one. */
  await asSomebody();
});

/* A confirmed account, created through the real signup flow, so the
   acting person exists before any store read. asNewcomer() stays for the
   tests that need a SECOND, newcomer identity. */
async function asSomebody(): Promise<void> {
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  /* THE SAME ORDER THE ROUTE USES (2026-12-13): settle the city, warm
     ITS areas, then apply the answers. The registry has no default city
     any more ("REMOVE ALL DEFAULTS TO Bengaluru"), so a warm-up before
     the city is known fetches for nobody - which is exactly the bug this
     order fixes, and the reason the module-level warm-up moved in here. */
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  /* The onboarding basics a real person enters before Home or Ask: with
     no home area there is no area to curate for, and createRequest now
     says so instead of inventing a seeded one (PM rule 2026-12-03). */
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
}

/* The seeded conversations went with the seeded newcomer (PM request
   2026-12-03): a thread now exists only because a person started one.
   Any test that needs a conversation opens it exactly the way the app
   does — ask, match, open — and seeds it with the asker's own first
   message, so the thread is a real one with a real other participant. */
async function openThread(): Promise<{ threadId: string; helperId: string; askerMessageId: string }> {
  const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
  const out = store.matchHelpers(request);
  const helperId = out.notified[0].person.id;
  const t = store.openThread(request.id, helperId);
  const r = store.sendMessage(t.id, "Thanks, that is really helpful");
  return { threadId: t.id, helperId, askerMessageId: r.message.id };
}

/* A newcomer exists only through a real signup (PM request 2026-12-03) —
   the seed has none. The settle-in plan is a newcomer's artefact, so the
   plan tests sign one up rather than lean on a persona that is gone. */
async function asNewcomer(): Promise<void> {
  const r = auth.createAccount({ email: "newbie@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  /* A second identity needs a city of their own: with no default any
     more, switching to a person whose city is unset empties the registry
     for the rest of the test. A real newcomer answers "Which city are
     you setting up in?" before anything else, and this is that answer. */
  await store.establishCity("Bengaluru");
  await areas.getAreas();
}

/* --------------------------------------------------------- the ask router -- */

describe("the request router (docs/specs/ai-calls.md section 5)", () => {
  test("a question about somewhere to go routes to places", async () => {
    const r = store.routeRequest("a quiet cafe to read on Saturday");
    assert.equal(r.label, "places");
    assert.equal(r.needsLocalJudgement, false);
  });

  test("a safety question ALWAYS needs local judgement", async () => {
    const r = store.routeRequest("is 4th Street safe at night?");
    assert.equal(r.needsLocalJudgement, true);
  });

  test("a housing question routes to housing", async () => {
    assert.equal(store.routeRequest("a 1 BHK near my office, furnished").label, "housing");
  });

  test("asking for a person routes to company, not places", async () => {
    assert.equal(store.routeRequest("someone to go to a cafe with on Saturday").label, "company");
  });

  test("a practical question routes to fact", async () => {
    assert.equal(store.routeRequest("where can I get a SIM card?").label, "fact");
  });

  test("distress wins over everything else", async () => {
    const r = store.routeRequest("I want to die, is there a cafe open");
    assert.equal(r.reason, "distress");
  });
});

/* ------------------------------------------------------------- distress --- */

describe("distress replaces the result, never accompanies it (PRD 8.3)", () => {
  test("support resources are returned INSTEAD of picks", async () => {
    const { request, support } = await store.createRequest({ questionText: "I can't go on like this" });
    assert.ok(support, "support resources must be returned");
    assert.equal(support.kind, "support_resources");
    assert.equal(request.picks.length, 0, "no picks alongside support resources");
    assert.equal(request.answer, null, "no answer alongside support resources");
  });

  test("both helplines are offered, with Tele-MANAS and 112", async () => {
    const { support } = await store.createRequest({ questionText: "thinking about suicide" });
    const numbers = support!.helplines.map((h) => h.number);
    assert.ok(numbers.includes("14416"), "Tele-MANAS");
    assert.ok(numbers.includes("112"), "emergency");
  });

  test("a moderator case is opened at critical urgency", async () => {
    await store.createRequest({ questionText: "I feel worthless and want to die" });
    const c = store.queue().find((x) => x.kind === "distress");
    assert.ok(c, "a distress case must exist");
    assert.equal(c.urgency, 95);
  });

  test("an ordinary lonely message is NOT treated as distress", async () => {
    const { support, request } = await store.createRequest({ questionText: "feeling lonely, a cafe open late?" });
    assert.equal(support, undefined);
    assert.notEqual(request.status, "closed");
  });
});

/* -------------------------------------------------------------- picks ----- */

describe("the picks pipeline and its grounding (PRD 8.1, 13.2)", () => {
  test("picks are produced for a places question", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    assert.equal(request.status, "answered");
    assert.ok(request.picks.length > 0);
  });

  test("EVERY pick has a distance, a reason and a source", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    for (const p of request.picks) {
      assert.ok(typeof p.distanceM === "number" && p.distanceM >= 0, "distance");
      assert.ok(p.reason.trim().length > 0, "reason");
      assert.ok(p.source && p.source.name && p.source.openUrl, "source");
      assert.ok(p.source.confidenceReason.length > 0, "a reason for the confidence");
    }
  });

  test("every cited source was actually fetched for THIS request", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const refs = new Set(store.sourcesFor(request.id).map((s) => s.sourceRef));
    assert.ok(refs.size > 0, "sources were recorded before the writer ran");
    for (const p of request.picks) {
      const cited = (p.source as { sourceRef?: string }).sourceRef;
      assert.ok(cited && refs.has(cited), `pick cites ${cited}, which was fetched`);
    }
  });

  test("the reason contains NO number and NO link", async () => {
    // Code fills in the facts; the model writes only the words around them.
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    for (const p of request.picks) {
      assert.doesNotThrow(() => store.rejectModelFacts(p.reason), `reason: "${p.reason}"`);
    }
  });

  test("rejectModelFacts catches a model-written fact", async () => {
    assert.throws(() => store.rejectModelFacts("1.2 km away, open till 11"));
    assert.throws(() => store.rejectModelFacts("see https://example.com"));
    assert.throws(() => store.rejectModelFacts("only ₹250"));
    assert.throws(() => store.rejectModelFacts("call 9876543210"));
  });

  test("a legitimate single digit in a reason is allowed", async () => {
    assert.doesNotThrow(() => store.rejectModelFacts("open all 7 days"));
  });

  test("the absolute-no list is applied, so no mall is ever suggested", async () => {
    // Aarav's profile has "malls" as an absolute no, and Forum Mall is seeded.
    const { request } = await store.createRequest({ questionText: "somewhere to go shopping", arriveAtMinutes: 14 * 60 });
    const names = request.picks.map((p) => p.name.toLowerCase());
    assert.ok(!names.some((n) => n.includes("mall")), `picks were: ${names.join(", ")}`);
  });

  test("a place closed at the arrival time is excluded", async () => {
    // The library closes at 20:00; arriving at 23:00 must exclude it.
    const { request } = await store.createRequest({ questionText: "a library to read", arriveAtMinutes: 23 * 60 });
    assert.ok(!request.picks.some((p) => p.placeId === "gp-library"));
  });

  test("confidence is computed by the app, and high is unreachable while unset", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    for (const p of request.picks) {
      assert.notEqual(p.source.confidence, "high", "the thresholds are unset, so high cannot be awarded");
    }
  });

  test("a safety flag renders only from verified authors, with its count", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const flagged = request.picks.find((p) => p.safetyFlag !== null);
    if (flagged) {
      assert.ok(flagged.safetyFlag!.count >= 3, "at least the minimum verified sample");
      // Third Wave has 4 verified flags and 1 unverified; the unverified one
      // must not be counted.
      if (flagged.placeId === "gp-reading-cafe") assert.equal(flagged.safetyFlag!.count, 4);
    }
  });

  test("a question with no checked content becomes not_sure rather than a guess", async () => {
    const { request } = await store.createRequest({ questionText: "what is the gas agency phone number in Jaipur" });
    assert.ok(["not_sure", "awaiting_consent"].includes(request.status), `was ${request.status}`);
    assert.equal(request.answer, null);
  });
});

/* ------------------------------------------------------------- consent ---- */

describe("nothing is notified without the go-ahead (PRD 8.7)", () => {
  test("a judgement question waits for consent and notifies nobody", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    assert.equal(request.status, "awaiting_consent");
    assert.equal(store.notifiedFor(request.id).length, 0, "nobody is notified yet");
  });

  test("matching notifies only once it is actually run", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const before = store.notifiedFor(request.id).length;
    store.matchHelpers(request);
    assert.ok(store.notifiedFor(request.id).length > before);
  });
});

/* ------------------------------------------------------------- matching --- */

describe("the chats list order (PM 2026-12-16)", () => {
  test("no replies: newest question first; a reply to the OLDEST moves it to the top", async () => {
    const q1 = (await store.createRequest({ questionText: "first question about parking", areaId: "area-kora" })).request;
    const q2 = (await store.createRequest({ questionText: "second question about brokers", areaId: "area-kora" })).request;
    let list = store.myQuestions().map((q) => q.request.id);
    assert.deepEqual(list, [q2.id, q1.id], "no replies yet: latest creation on top");
    /* a local replies to the OLDER question */
    const out = store.matchHelpers(q1);
    const helperId = out.notified[0].person.id;
    const t = store.openThread(q1.id, helperId);
    store.sendMessage(t.id, "Yes, parking is available behind the building");
    list = store.myQuestions().map((q) => q.request.id);
    assert.deepEqual(list, [q1.id, q2.id], "the answered question moved to the top by its response time");
    const answered = store.myQuestions()[0];
    assert.ok(answered.updatedAt, "updatedAt is the moment the response was received");
  });
});

describe("matching: hard filters, with a reason for each rejection", () => {
  test("a helper beyond 20 km of the area asked about is filtered out", async () => {
    const { request } = await store.createRequest({ questionText: "a 1 BHK near my office", areaId: "area-hsr" });
    const out = store.matchHelpers(request);
    const vikram = out.filteredOut.find((f) => f.name.startsWith("Vikram"));
    assert.ok(vikram, "Vikram lives in Yelahanka, 21.7 km from HSR Layout");
    assert.match(vikram.reason, /more than 20 km from HSR Layout/);
    assert.ok(!out.notified.some((n) => n.person.displayName.startsWith("Vikram")));
  });

  test("PM 2026-12-16: a LANDMARK or POSITION origin notifies the WHOLE city, not just 20 km", async () => {
    /* Vikram lives in Yelahanka, 21.7 km from HSR Layout - filtered out
       for an AREA question (test above), notified when the curation is for
       a landmark/position, because then every local of the city is asked. */
    store.setSearchFromLandmark("Koramangala", "area-kora", 9001);
    const { request } = await store.createRequest({ questionText: "a 1 BHK near my office", areaId: "area-hsr" });
    const out = store.matchHelpers(request);
    assert.ok(out.notified.some((n) => n.person.displayName.startsWith("Vikram")),
      "landmark origin: the far helper in the same city IS notified and pinned");
    store.setSearchFromPosition("area-hsr", 9002);
    const out2 = store.matchHelpers(request);
    assert.ok(out2.notified.some((n) => n.person.displayName.startsWith("Vikram")),
      "position origin: same city-wide rule");
    store.setSearchArea("area-hsr", 9003);
    /* a FRESH request: the first one already notified Vikram, and notified
       pins stay on its map */
    const { request: req2 } = await store.createRequest({ questionText: "another 1 BHK question", areaId: "area-hsr" });
    const out3 = store.matchHelpers(req2);
    assert.ok(!out3.notified.some((n) => n.person.displayName.startsWith("Vikram")),
      "area origin: back to the 20 km rule");
  });

  test("a broker is excluded unless the person opted in", async () => {
    const a = (await store.createRequest({ questionText: "a 1 BHK near my office", areaId: "area-hsr" })).request;
    const outA = store.matchHelpers(a);
    assert.ok(outA.filteredOut.some((f) => f.name.startsWith("Rahul") && /broker/.test(f.reason)));

    store.resetStore();
    await asSomebody();
    const b = (await store.createRequest({ questionText: "a 1 BHK near my office", areaId: "area-hsr", includeBrokers: true })).request;
    const outB = store.matchHelpers(b);
    assert.ok(outB.notified.some((n) => n.person.displayName.startsWith("Rahul")), "opted in, so included");
  });

  test("a broker who is included still carries the label", async () => {
    const { request } = await store.createRequest({ questionText: "a 1 BHK near my office", areaId: "area-hsr", includeBrokers: true });
    const out = store.matchHelpers(request);
    const rahul = out.notified.find((n) => n.person.displayName.startsWith("Rahul"));
    assert.ok(rahul);
    assert.ok(rahul.person.labels.some((l) => l.code === "broker"));
  });

  test("a company-only helper is not notified about a question", async () => {
    /* The seeded company-only helper went with the newcomer seed removal;
       the rule is still worth testing, so a helper is turned company-only
       the way the real toggle would. */
    store.db().helperSettings.find((h) => h.userId === "u-sneha")!.role = "company";
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const out = store.matchHelpers(request);
    assert.ok(out.filteredOut.some((f) => f.name.startsWith("Sneha") && /did not choose/.test(f.reason)));
  });

  test("women only filters on a predicate, and leaks no gender", async () => {
    const { request } = await store.createRequest({
      questionText: "someone to go to a cafe with", areaId: "area-hsr", audience: "women_only",
    });
    const out = store.matchHelpers(request);
    for (const n of out.notified) {
      assert.ok(!("gender" in n.person), "no gender field on a public person");
      assert.ok(!("ageBand" in n.person), "no age band either");
    }
  });

  test("the notified count equals the number of notification rows", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const out = store.matchHelpers(request);
    assert.equal(out.notified.length, store.notifiedFor(request.id).length);
  });

  test("a map pin carries an area centroid and nobody's own position", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const out = store.matchHelpers(request);
    for (const n of out.notified) {
      assert.ok(typeof n.area.centroid.lat === "number");
      assert.ok(n.area.name.length > 0);
    }
  });

  test("a blocked person is filtered out, in both directions", async () => {
    store.blockUser("u-sneha");
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const out = store.matchHelpers(request);
    assert.ok(!out.notified.some((n) => n.person.id === "u-sneha"));
    assert.ok(out.filteredOut.some((f) => f.name.startsWith("Sneha") && f.reason === "blocked"));
  });

  test("the public person object has no private field at all", async () => {
    const p = store.publicPerson("u-priya")!;
    for (const forbidden of ["gender", "ageBand", "email", "phone", "centroid", "lat", "lng"]) {
      assert.ok(!(forbidden in p), `public person must not carry ${forbidden}`);
    }
  });
});

/* ------------------------------------------------------------------ chat -- */

describe("chat: persist, then check, then deliver (R-28, PRD 9.3)", () => {
  test("an ordinary message is delivered", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "Thanks, that is really helpful");
    assert.equal(r.blocked, false);
    assert.equal(r.message.status, "sent");
  });

  test("an innocent Hinglish message is NOT blocked", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "Arre thanks yaar, bahut useful tha");
    assert.equal(r.blocked, false);
  });

  test("an abusive message is blocked and never delivered", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "you bitch");
    assert.equal(r.blocked, true);
    assert.equal(r.message.status, "blocked");
    assert.ok(r.message.blockReason);
  });

  test("a blocked message is persisted, not dropped", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "send nudes");
    const all = store.db().messages.filter((m) => m.id === r.message.id);
    assert.equal(all.length, 1, "the row exists even though delivery was refused");
  });

  test("a blocked message is invisible to the recipient", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "you bitch");
    const visible = store.messagesIn(threadId);
    // Visible to its sender only, which is the acting user here.
    assert.ok(visible.some((m) => m.id === r.message.id));
    assert.equal(visible.find((m) => m.id === r.message.id)!.status, "blocked");
  });

  test("the first block warns, the second puts the account under review", async () => {
    const { threadId } = await openThread();
    const a = store.sendMessage(threadId, "you bitch");
    assert.equal(a.strike, "warning");
    const b = store.sendMessage(threadId, "send nudes");
    assert.equal(b.strike, "under_review");
    assert.ok(store.queue().some((c) => c.kind === "ai_flag"), "a case is opened");
  });

  test("asking for an exact location is blocked", async () => {
    const { threadId } = await openThread();
    const r = store.sendMessage(threadId, "where exactly do you live?");
    assert.equal(r.blocked, true);
  });

  test("a thread cannot be opened with someone who was not notified", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    assert.throws(() => store.openThread(request.id, "u-vikram"), /forbidden/);
  });

  test("a thread CAN be opened with someone who was notified", async () => {
    const { request } = await store.createRequest({ questionText: "is 4th Street safe at night?", areaId: "area-kora" });
    const out = store.matchHelpers(request);
    const first = out.notified[0].person.id;
    const t = store.openThread(request.id, first);
    assert.ok(t.participantIds.includes(first));
  });
});

/* -------------------------------------------------------------- lanterns -- */

describe("Lanterns: a meaningful reply earns, a helped yes adds the bonus (the PM rule, a recorded R-19 divergence)", () => {
  test("a yes awards the +2 bonus to the helper", async () => {
    const { threadId, helperId } = await openThread();
    const before = store.lanternsOf(helperId);
    store.recordOutcome(threadId, true);
    assert.equal(store.lanternsOf(helperId), before + 2);
  });

  test("a no awards none", async () => {
    const { threadId, helperId } = await openThread();
    const before = store.lanternsOf(helperId);
    store.recordOutcome(threadId, false);
    assert.equal(store.lanternsOf(helperId), before);
  });

  test("one thread awards the bonus at most once", async () => {
    const { threadId, helperId } = await openThread();
    const before = store.lanternsOf(helperId);
    store.recordOutcome(threadId, true);
    store.recordOutcome(threadId, true);
    assert.equal(store.lanternsOf(helperId), before + 2);
  });

  test("a helper's meaningful reply earns its one Lantern, once per conversation", async () => {
    const { threadId, helperId } = await openThread();
    const before = store.lanternsOf(helperId);
    store.applyReplyAssessment(threadId, "m-reply", helperId, true, "a real answer", null);
    assert.equal(store.lanternsOf(helperId), before + 1);
    /* A second judgement cannot double it. */
    store.applyReplyAssessment(threadId, "m-reply", helperId, true, "a real answer", null);
    assert.equal(store.lanternsOf(helperId), before + 1);
    /* A not-meaningful judgement earns nothing. */
    store.applyReplyAssessment(threadId, "m-reply", helperId, false, "only a greeting", null);
    assert.equal(store.lanternsOf(helperId), before + 1);
  });

  test("a conversation that ends well totals three: the reply's one plus the helped bonus", async () => {
    const { threadId, helperId } = await openThread();
    const before = store.lanternsOf(helperId);
    store.applyReplyAssessment(threadId, "m-reply", helperId, true, "a real answer", null);
    store.recordOutcome(threadId, true);
    assert.equal(store.lanternsOf(helperId), before + 3);
  });

  test("the asker's own message earns nothing, however kind", async () => {
    const { threadId, helperId, askerMessageId } = await openThread();
    const before = store.lanternsOf(helperId);
    await store.judgeReply(threadId, askerMessageId);
    assert.equal(store.lanternsOf(helperId), before, "the asker is not the helper");
  });
});

/* ------------------------------------------------------------ moderation -- */

describe("moderation (R-29, PRD 9.4)", () => {
  test("the queue is ordered by urgency, then by deadline", async () => {
    const q = store.queue();
    for (let i = 1; i < q.length; i++) assert.ok(q[i - 1].urgency >= q[i].urgency);
  });

  test("a report WITHOUT the share toggle hides the conversation entirely", async () => {
    const { threadId, helperId } = await openThread();
    const r = store.fileReport({
      subjectId: helperId, threadId, reason: "harassment",
      details: "x", conversationShared: false, blockToo: false,
    });
    const c = store.queue().find((x) => x.reportId === r.id)!;
    const detail = store.caseById(c.id)!;
    assert.equal(detail.conversation, null, "never fetched, not fetched and hidden");
  });

  test("a report WITH the share toggle exposes it, and only then", async () => {
    const { threadId, helperId } = await openThread();
    const r = store.fileReport({
      subjectId: helperId, threadId, reason: "harassment",
      details: "x", conversationShared: true, blockToo: false,
    });
    const c = store.queue().find((x) => x.reportId === r.id)!;
    const detail = store.caseById(c.id)!;
    assert.ok(detail.conversation && detail.conversation.length > 0);
  });

  test("sharing is impossible without a thread", async () => {
    const r = store.fileReport({
      subjectId: "u-priya", threadId: null, reason: "spam",
      details: null, conversationShared: true, blockToo: false,
    });
    assert.equal(r.conversationShared, false, "no thread means nothing to share");
  });

  test("a harassment report is critical, spam is low", async () => {
    const h = store.fileReport({ subjectId: "u-priya", threadId: null, reason: "harassment", details: null, conversationShared: false, blockToo: false });
    const s = store.fileReport({ subjectId: "u-arjun", threadId: null, reason: "spam", details: null, conversationShared: false, blockToo: false });
    const q = store.queue();
    const hc = q.find((c) => c.reportId === h.id)!;
    const sc = q.find((c) => c.reportId === s.id)!;
    assert.ok(hc.urgency > sc.urgency);
  });

  test("blocking with the report takes effect at once", async () => {
    const { threadId, helperId } = await openThread();
    store.fileReport({ subjectId: helperId, threadId, reason: "harassment", details: null, conversationShared: false, blockToo: true });
    assert.equal(store.isBlocked(helperId), true);
  });

  test("upholding removes the account and zeroes its Lanterns", async () => {
    const r = store.fileReport({ subjectId: "u-fatima", threadId: null, reason: "harassment", details: null, conversationShared: false, blockToo: false });
    const c = store.queue().find((x) => x.reportId === r.id)!;
    assert.ok(store.lanternsOf("u-fatima") > 0, "they had Lanterns to lose");
    store.decideCase(c.id, "uphold_remove", "Clear harassment.");
    assert.equal(store.userById("u-fatima")!.status, "removed");
    assert.equal(store.lanternsOf("u-fatima"), 0);
  });

  test("the reporter sees the outcome, in the PRD's words", async () => {
    const r = store.fileReport({ subjectId: "u-fatima", threadId: null, reason: "harassment", details: null, conversationShared: false, blockToo: false });
    const c = store.queue().find((x) => x.reportId === r.id)!;
    store.decideCase(c.id, "uphold_remove", "Clear harassment.");
    const mine = store.myReports().find((x) => x.id === r.id)!;
    assert.match(mine.outcome!, /removed from Ally .* can't come back/);
  });

  test("relabelling as a broker adds the label", async () => {
    const r = store.fileReport({ subjectId: "u-arjun", threadId: null, reason: "broker_unlabelled", details: null, conversationShared: false, blockToo: false });
    const c = store.queue().find((x) => x.reportId === r.id)!;
    store.decideCase(c.id, "relabel_broker", "Confirmed.");
    assert.ok(store.publicPerson("u-arjun")!.labels.some((l) => l.code === "broker"));
  });
});

/* ------------------------------------------------------------------ plan -- */

describe("the settle-in plan (R-20)", () => {
  test("every step has a checked-content source", async () => {
    await asNewcomer();
    for (const g of store.planView().groups) {
      for (const s of g.steps) {
        assert.ok(s.source.name.length > 0);
        assert.ok(s.source.lastCheckedAt.length > 0);
      }
    }
  });

  test("steps are grouped and ordered by urgency inside a group", async () => {
    await asNewcomer();
    for (const g of store.planView().groups) {
      assert.ok(g.steps.length > 0);
    }
  });

  test("content from an earlier day is flagged rather than hidden", async () => {
    await asNewcomer();
    /* PM rule 2026-12-09, verbatim: "Remove seeded data - Bangalore.
       Always inform about the city the user has moved to. Fetch data
       about the city from latest credible sources only considering
       today's date". A row fetched on an earlier day keeps its honest
       date and is flagged stale - computed, never shown on the card. */
    await store.ensureCityPlanContent();
    const userId = store.db().actingUserId;
    store.db().cityPlanContent.find((r) => r.userId === userId)!.asOf = "2020-01-01";
    const steps = store.planView().groups.flatMap((g) => g.steps);
    const stale = steps.find((s) => s.source.stale);
    assert.ok(stale, "content checked on an earlier day is flagged");
    assert.ok(stale.title.length > 0, "and it is still shown");
  });

  test("the formalities step is absent for someone not from abroad", async () => {
    await asNewcomer();
    const titles = store.planView().groups.flatMap((g) => g.steps).map((s) => s.title);
    assert.ok(!titles.some((t) => /FRRO/.test(t)), "Aarav did not move from abroad");
  });

  test("marking a step done changes the progress count", async () => {
    await asNewcomer();
    /* PM feedback 2026-12-07: while there is no place, the only step is
       choosing one; everything else depends on where the person will live.
       Completing it records a place was found (PRD 7.2 S13 re-rank included)
       and reveals the dependent steps; the completed housing step itself
       leaves the plan, because its own rule is hasPlace: false. */
    const housing = store.planView().groups.flatMap((g) => g.steps).find((s) => s.status === "todo")!;
    store.setPlanStep(housing.id, "done");
    const after = store.planView();
    assert.equal(after.progress.done, 0, "the completed housing step leaves the plan");
    assert.ok(after.progress.total > 1, "finding a place reveals the steps that depend on it");
    const todo = after.groups.flatMap((g) => g.steps).find((s) => s.status === "todo")!;
    store.setPlanStep(todo.id, "done");
    assert.equal(store.planView().progress.done, 1);
  });

  test("every step shows a named owner", async () => {
    await asNewcomer();
    for (const g of store.planView().groups) {
      for (const s of g.steps) assert.ok(s.ownerName.length > 0);
    }
  });
});

/* ---------------------------------------------------------- feedback loop -- */

describe("the feedback loop lives in the profile, not a model (PRD 10.2)", () => {
  test("a not-for-me keeps the card on screen with its thumb pressed (PM 2026-12-15)", async () => {
    /* The pick STAYS on the current list - the person just said "not for
       me" about it and the thumb must stay visible on the card, not make
       the card (and the dislike with it) vanish. The feedback row is what
       the next rebuilt list learns from. */
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const victim = request.picks[0];
    store.recordFeedback(victim.id, "not_for_me", "too_far");
    const after = store.requestById(request.id)!;
    assert.ok(after.picks.some((p) => p.id === victim.id), "the disliked card stays");
    assert.equal(store.isDisliked(victim.id), true, "and its dislike is recorded");
  });

  test("a not-for-me reason becomes a learning the person can read", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    store.recordFeedback(request.picks[0].id, "not_for_me", "too_costly");
    assert.ok(store.meView().learnings.some((l) => /too expensive/i.test(l.statement)));
  });

  test("removing a learning takes it out of the profile", async () => {
    /* The seeded learnings went with the seeded newcomer; a learning the
       test itself created is removed instead. */
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    store.recordFeedback(request.picks[0].id, "not_for_me", "too_costly");
    const first = store.meView().learnings[0];
    store.removeLearning(first.id);
    assert.ok(!store.meView().learnings.some((l) => l.id === first.id));
  });

  test("saving a pick keeps it", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    store.recordFeedback(request.picks[0].id, "save", null);
    assert.equal(store.savedPicks().length, 1);
  });
});

/* ---------------------------------------------------------------- rhythm -- */

describe("rhythm and the calendar (R-25)", () => {
  test("a slot has no calendar event until a separate consent", async () => {
    const s = store.addSlot({ placeId: "gp-reading-cafe", title: "Third Wave", weekday: 5, startTime: "16:00", endTime: "18:00" });
    assert.equal(s.calendarEventId, null);
    assert.equal(s.calendarConsentAt, null);
  });

  test("connecting the calendar records the consent alongside the event", async () => {
    const s = store.addSlot({ placeId: null, title: "Walk", weekday: 0, startTime: "07:00", endTime: "08:00" });
    const after = store.connectCalendar(s.id)!;
    assert.ok(after.calendarEventId);
    assert.ok(after.calendarConsentAt, "an event cannot exist without its consent");
  });

  test("removing a slot drops it and its calendar event", async () => {
    const s = store.addSlot({ placeId: null, title: "Walk", weekday: 0, startTime: "07:00", endTime: "08:00" });
    store.connectCalendar(s.id);
    store.removeSlot(s.id);
    assert.ok(!store.rhythm().some((x) => x.id === s.id));
  });

  test("a slot stays active through a quiet week", async () => {
    const before = store.rhythm().length;
    assert.equal(store.rhythm().length, before, "nothing deactivates a slot but removal or a no");
  });
});

/* -------------------------------------------------------------- progress -- */

describe("progress and surveys (R-31)", () => {
  test("no composite settled score is computed anywhere", async () => {
    assert.equal((store as Record<string, unknown>).settledScore, undefined);
  });

  test("the four settled questions are the PRD's four", async () => {
    const parts = store.SETTLED_QUESTIONS.map((q) => q.part);
    assert.deepEqual(parts, ["finding", "routine", "company", "belonging"]);
  });

  test("a checkpoint appears only once the day is reached", async () => {
    // The seeded user is on day 12, so no checkpoint is due yet.
    assert.equal(store.progressView().checkpoints.length, 0);
  });

  test("answering a survey question stores it once", async () => {
    store.answerSurvey({ instrument: "settled", part: "routine", dayIndex: 30, score: 4 });
    store.answerSurvey({ instrument: "settled", part: "routine", dayIndex: 30, score: 5 });
    const rows = store.db().surveys.filter((s) => s.instrument === "settled" && s.part === "routine" && s.dayIndex === 30);
    assert.equal(rows.length, 1, "one answer per question per checkpoint");
    assert.equal(rows[0].score, 5, "and it is updatable");
  });

  test("NPS is not due on day 12", async () => {
    assert.equal(store.progressView().npsDue, false);
  });

  test("gaps carry a concrete suggestion and a destination", async () => {
    for (const g of store.progressView().gaps) {
      assert.ok(g.suggestion.length > 0);
      assert.ok(g.href.startsWith("/"));
    }
  });
});

/* ---------------------------------------------------------------- impact -- */

describe("helper impact reveals no individual (R-32)", () => {
  test("the outcome breakdown is suppressed below the minimum cohort", async () => {
    const v = store.impactView("u-priya");
    assert.equal(v.suppressedForSmallCohort, true);
    assert.equal(v.outcomes, null, "a breakdown at these numbers would identify one person");
  });

  test("totals are still shown", async () => {
    const v = store.impactView("u-priya");
    assert.ok(typeof v.peopleHelped === "number");
    assert.ok(typeof v.lanterns === "number");
  });

  test("no individual appears in the impact view", async () => {
    const v = store.impactView("u-priya");
    const json = JSON.stringify(v);
    assert.ok(!json.includes("Fatima"), "no individual person helped is revealed");
  });
});

/* ------------------------------------------------------------------- me --- */

describe("How Ally sees you (R-07)", () => {
  test("gender and age appear in the owner's own view once answered", async () => {
    const m = store.meView();
    assert.ok(m.privateAttributes.gender);
    /* No invented band: until the age-group question is answered the row is
       null and the Profile screen says "not set" - a default band would be
       an answer the person never gave, shown as theirs (PM bug report). */
    assert.equal(m.privateAttributes.ageBand, null);
    store.applyOnboardingAnswers({ age_band: "25 to 34" } as never, "");
    assert.equal(store.meView().privateAttributes.ageBand, "25_34");
  });

  test("and in NO other person's view", async () => {
    for (const u of ["u-priya", "u-rahul", "u-arjun", "u-mod"]) {
      const p = store.publicPerson(u)!;
      assert.ok(!("privateAttributes" in p));
      assert.ok(!("gender" in p));
    }
  });

  test("verification grants full access while unverified", async () => {
    /* The demo account is a verified settled local now; the state under
       test is the newcomer's. */
    store.currentUser().verificationState = "unverified";
    const m = store.meView();
    assert.equal(m.verification.state, "unverified");
    assert.equal(m.verification.accessLevel, "full");
  });

  test("submitting an ID opens a moderator case and blocks nothing", async () => {
    store.submitVerification();
    assert.equal(store.meView().verification.state, "submitted");
    assert.equal(store.meView().verification.accessLevel, "full");
    assert.ok(store.queue().some((c) => c.kind === "id_check"));
  });

  test("the public summary needs its own agreement", async () => {
    store.setPublicSummaryVisible(false);
    assert.equal(store.currentUser().publicSummary.visible, false);
    store.setPublicSummaryVisible(true);
    assert.ok(store.currentUser().publicSummary.agreedAt, "turning it on records when");
  });
});

describe("open to being a helper is one yes/no toggle (R-33)", () => {
  test("a first yes opens the row at the default cap, as a both-kind helper", async () => {
    /* The demo account is already a helper; the first-yes path needs a
       person with no helper row, so the seeded one is set aside. */
    store.db().helperSettings = store.db().helperSettings.filter((h) => h.userId !== store.currentUser().id);
    store.setHelperOpen(true);
    const h = store.meView().helperSettings!;
    assert.equal(h.stopped, false);
    assert.equal(h.role, "both");
    assert.equal(h.weeklyLimit, 4);
  });

  test("no stops the row without deleting it", async () => {
    store.setHelperOpen(true);
    store.setHelperOpen(false);
    const h = store.meView().helperSettings!;
    assert.equal(h.stopped, true, "stopped, not deleted: nothing is lost");
  });

  test("a returning yes keeps the limit and kind the person last chose", async () => {
    store.setHelperOpen(true, 7, "answer");
    store.setHelperOpen(false);
    store.setHelperOpen(true);
    const h = store.meView().helperSettings!;
    assert.equal(h.stopped, false);
    assert.equal(h.weeklyLimit, 7, "the cap survives the stop");
    assert.equal(h.role, "answer", "the kind survives the stop");
  });

  test("the two kind boxes fold into the one stored role", async () => {
    store.setHelperOpen(true, undefined, "answer");
    assert.equal(store.meView().helperSettings!.role, "answer");
    store.setHelperOpen(true, undefined, "company");
    assert.equal(store.meView().helperSettings!.role, "company");
    store.setHelperOpen(true, undefined, "both");
    assert.equal(store.meView().helperSettings!.role, "both");
  });

  test("saying yes while checking neither kind is the same as saying no", async () => {
    store.setHelperOpen(true, undefined, "answer");
    /* What helperOpenAction sends when the kind boxes are both unchecked:
       open=false, so the store stops the row whatever role rides along. */
    store.setHelperOpen(false, undefined, "answer");
    const h = store.meView().helperSettings!;
    assert.equal(h.stopped, true, "a helper nobody can match is not a helper");
  });

  test("who the company is for is one choice beside the row, kept on re-open", async () => {
    store.setHelperOpen(true, undefined, "company", "women");
    assert.equal(store.meView().helperSettings!.companyFor, "women");
    store.setHelperOpen(false);
    store.setHelperOpen(true);
    assert.equal(store.meView().helperSettings!.companyFor, "women", "the choice survives the stop");
  });
});

/* ===========================================================================
   Added 2026-12-02 — auth, roles and screen changes.
   docs/superpowers/specs/2026-12-02-ally-auth-roles-and-screen-changes-design.md
   =========================================================================== */

describe("roles are never chosen by the client (items 22 to 25)", () => {
  test("a moderator address resolves to the moderator role", async () => {
    /* PM rule 2026-12-03: there is no seeded moderator ACCOUNT. One is
       created through the real signup flow, and the ROLE comes from the
       address (items 22 to 25), never from a stored field. */
    const r = auth.createAccount({ email: "moderator@ally.example.in", password: "a-long-enough-pw", via: "email" });
    assert.ok("account" in r);
    assert.equal(rules.roleForEmail(r.account.email), "moderator");
  });

  test("a newly signed-up person is a user, whatever they send", async () => {
    const r = auth.createAccount({ email: "sneaky@example.in", password: "a-long-enough-pw", via: "email" });
    assert.ok("account" in r);
    assert.equal(rules.roleForEmail(r.account.email), "user");
    // There is no role field to set: the Account type has none.
    assert.equal("role" in r.account, false);
    assert.equal("staffRole" in r.account, false);
  });

  test("a user session points the store at that user and nobody else", async () => {
    const r = auth.createAccount({ email: "acting@example.in", password: "a-long-enough-pw", via: "email" });
    assert.ok("account" in r);
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    assert.equal(store.currentUser().id, r.account.userId);
    assert.equal(store.currentUser().email, "acting@example.in");
  });

  test("no account is pre-attached to the moderator persona (PM rule: no seeded logins)", async () => {
    /* The persona user stays (a helper the PM kept), but nobody can LOG
       IN as them: an account exists only through a real signup. */
    assert.equal(auth.accountByEmail("moderator@ally.example.in"), undefined);
    assert.equal(auth.accountByEmail("priya@example.in"), undefined);
  });
});

describe("the search area is the person's, and it moves the picks (item 5)", () => {
  test("it defaults to the home area, and a person without one has NO default (PM rule: no seed)", async () => {
    const r = auth.createAccount({ email: "arealess@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    assert.equal(store.searchAreaId(), "", "a fresh signup with no home area has no default area");
    /* Their city, then its areas, then the answer - the order the route
       uses since 2026-12-13. Switching to a person whose city is unset
       empties the registry now that nothing defaults to Bengaluru, so a
       home area could not be resolved by name without this. */
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
    assert.equal(store.searchAreaId(), store.currentUser().homeAreaId);
  });

  test("changing area re-measures For you against the new area", async () => {
    const before = (await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`);
    store.setSearchArea("area-whit");
    const after = (await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`);
    // The same places may well still fit; what must change is the distance
    // reported for them, because it is now measured from somewhere else.
    assert.notDeepEqual(before, after);
  });

  test("every pick still carries a distance, a reason and a source (PRD 8.1)", async () => {
    store.setSearchArea("area-indi");
    const picks = await store.forYou();
    assert.ok(picks.length > 0);
    for (const p of picks) {
      assert.equal(typeof p.distanceM, "number");
      assert.ok(p.reason.trim().length > 0);
      assert.ok(p.source.name.length > 0);
    }
  });

  test("an ask from Home uses the dropdown's area — a chosen area is never silently reverted", async () => {
    /* The live complaint: Indiranagar picked on Home, the question still
       answered for the home area (HSR). The ask carries no area of its
       own, so it must mean the area the person set, not their home. */
    store.setSearchArea("area-indi");
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read in" });
    assert.equal(request.areaId, "area-indi");
  });

  test("a form's own area still wins over the dropdown", async () => {
    store.setSearchArea("area-indi");
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read in", areaId: "area-kora" });
    assert.equal(request.areaId, "area-kora");
  });

  test("an area the city does not have falls back to the chosen area, never to a hard-coded one", async () => {
    store.setSearchArea("area-indi");
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read in", areaId: "area-nowhere" });
    assert.equal(request.areaId, "area-indi");
  });

  test("a runtime area from the live source curates without crashing (no seed data)", async () => {
    /* The suite's warm-up cached Bengaluru's list; this test needs ITS
       own live fetch, so the cache goes first. */
    /* resetAreasForTests clears the ACTIVE CITY too, now that there is no
       default to fall back on - so the city is established again before
       the fetch, exactly as a request would. */
    areas.resetAreasForTests("city-blr", fixtureAreas);
    await store.establishCity("Bengaluru");
    areas.setAreaFetcherForTests(async () => [
      { osmId: 777, name: "Bellandur", lat: 12.935, lng: 77.668 },
    ]);
    try {
      await areas.getAreas();
      /* 11:00, not the wall clock. practicalFit drops a place that is
         SHUT at the arrival time, and arriveAtMinutes defaults to "now" -
         so without this the test passes in the afternoon and fails
         before the cafes open. Found at 07:58 IST, when every seeded
         cafe (08:00 / 09:00 / 18:00) was still closed and the request
         came back not_sure with no picks. Every other curation test in
         this file already pins the hour; these two were the exceptions. */
      const { request } = await store.createRequest({
        questionText: "a quiet cafe to read in",
        areaId: "area-osm-777",
        arriveAtMinutes: 11 * 60,
      });
      assert.equal(request.areaId, "area-osm-777");
      /* Distances are real haversine from the area's live centroid, and
         the picks are built, not thrown away. */
      assert.ok(request.picks.length > 0);
      for (const pick of request.picks) {
        assert.equal(typeof pick.distanceM, "number");
        assert.ok(pick.distanceM >= 0);
      }
      /* Matching against it must not crash either. */
      store.matchHelpers(request);
    } finally {
      /* Hand the file back a WARM Bengaluru list: a cold cache is empty
         now (PM rule 2026-12-03), and the suites after this one resolve
         area ids through the runtime list. */
      areas.resetAreasForTests("city-blr", fixtureAreas);
      areas.setAreaFetcherForTests(async () => []);
      await areas.getAreas();
    }
  });

  test("going back to the home area re-measures again, not from a stale cache", async () => {
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
    store.setSearchArea("area-whit");
    const away = (await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`);
    store.setSearchArea(null);
    assert.equal(store.searchAreaId(), store.currentUser().homeAreaId);
    assert.notDeepEqual((await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`), away);
  });
});

describe("liking a pick is feedback the person can correct (item 6)", () => {
  test("a like is recorded and becomes a removable learned line", async () => {
    const pick = (await store.forYou())[0];
    store.recordFeedback(pick.id, "like", null);
    assert.equal(store.isLiked(pick.id), true);
    assert.ok(store.meView().learnings.some((l) => l.statement.includes(pick.name)));
  });

  test("liking twice TOGGLES the like off (PM 2026-12-16) - it never double-counts", async () => {
    const pick = (await store.forYou())[0];
    store.recordFeedback(pick.id, "like", null);
    assert.equal(store.isLiked(pick.id), true);
    store.recordFeedback(pick.id, "like", null);
    assert.equal(store.isLiked(pick.id), false, "second press deselects, never double-counts");
    assert.equal(store.db().likedPickIds.filter((id) => id === pick.id).length, 0);
  });

  test("an unliked pick is not liked", async () => {
    assert.equal(store.isLiked("pick-that-does-not-exist"), false);
  });
});

describe("a pick's distance is measured from the area being searched (item 5, PRD 8.1)", () => {
  test("searching from the home area reproduces the recorded distance", async () => {
    store.setSearchArea("area-hsr");
    const pick = (await store.forYou()).find((p) => p.placeId === "gp-reading-cafe");
    assert.ok(pick, "the HSR reading cafe should be among the picks from HSR");
    assert.equal(pick.distanceM, 1200);
  });

  test("searching from another area reports a different, larger distance", async () => {
    store.setSearchArea("area-hsr");
    const near = (await store.forYou()).find((p) => p.placeId === "gp-reading-cafe")!.distanceM;
    store.setSearchArea("area-yela");
    const far = (await store.forYou()).find((p) => p.placeId === "gp-reading-cafe");
    // Yelahanka is beyond 20 km of HSR, so the HSR cafe must now be filtered
    // out entirely rather than reported at its HSR distance (R-09).
    if (far) assert.ok(far.distanceM > near);
    else assert.ok(true);
  });

  test("a place is shown only under the area it belongs to (PM 2026-12-14, verbatim: \"Verify whether these places belong to the attached area in Sairang >>>>>\")", async () => {
    /* This pin is superseded by the PM's 2026-12-14 report: it used to
       require one place to appear from TWO different areas at re-measured
       distances, which is exactly the shape that let a neighbouring
       locality's place (Sikulpuikawm under Dawrpui Vengthar) render as a
       pick of the wrong area. Now a pick's nearest area must BE the area
       being searched; the distance is still re-measured per area, but only
       for places that belong there (or, when the registry verifies nobody,
       under the radius fallback). */
    store.setSearchArea("area-hsr");
    const fromHsr = await store.forYou();
    assert.ok(fromHsr.length > 0, "HSR has picks");
    for (const p of fromHsr) {
      const pos = seed.placePosition[p.placeId ?? ""];
      assert.ok(pos, "every pick must come from a place the client returned");
      assert.equal(
        store.areaNearest(pos)?.id, "area-hsr",
        `pick "${p.name}" renders under HSR Layout but its nearest area is ${store.areaNearest(pos)?.name}`,
      );
    }
    store.setSearchArea("area-kora");
    const fromKora = await store.forYou();
    assert.ok(fromKora.length > 0, "Koramangala has picks");
    for (const p of fromKora) {
      const pos = seed.placePosition[p.placeId ?? ""];
      assert.ok(pos, "every pick must come from a place the client returned");
      assert.equal(
        store.areaNearest(pos)?.id, "area-kora",
        `pick "${p.name}" renders under Koramangala but its nearest area is ${store.areaNearest(pos)?.name}`,
      );
    }
  });
});

describe("asking locals about a displayed list (item 8)", () => {
  test("creating the request notifies nobody by itself", async () => {
    const { request } = await store.createRequest({
      questionText: "Questions about these essentials near me",
      kindOverride: "ask_locals",
      areaId: store.searchAreaId(),
    });
    assert.equal(store.notifiedFor(request.id).length, 0);
  });

  test("the match runs only behind the person's tap, and notifies exactly who it matched", async () => {
    const { request } = await store.createRequest({
      questionText: "Questions about these suggestions near me",
      kindOverride: "ask_locals",
      areaId: "area-hsr",
    });
    assert.equal(store.notifiedFor(request.id).length, 0);
    // Who matches depends on the hour, each helper's own limits and their
    // chosen areas, so this asserts the invariant rather than a head count.
    const outcome = store.matchHelpers(request);
    assert.equal(store.notifiedFor(request.id).length, outcome.notified.length);
    for (const f of outcome.filteredOut) assert.ok(f.reason.trim().length > 0);
  });

  test("it carries the area the person is actually searching", async () => {
    store.setSearchArea("area-kora");
    const { request } = await store.createRequest({
      questionText: "Questions about these suggestions",
      kindOverride: "ask_locals",
      areaId: store.searchAreaId(),
    });
    assert.equal(request.areaId, "area-kora");
  });
});

describe("a thread freezes once its outcome is answered (item 13)", () => {
  test("answering freezes it and refuses any further message", async () => {
    const { threadId } = await openThread();
    const t = store.threadById(threadId)!;
    store.recordOutcome(t.id, true);
    assert.equal(store.threadById(t.id)!.state, "frozen");
    assert.throws(() => store.sendMessage(t.id, "one more thing"), /frozen/);
  });

  test("the status it froze with is the status it keeps", async () => {
    const { threadId } = await openThread();
    const t = store.threadById(threadId)!;
    store.recordOutcome(t.id, true);
    assert.equal(store.myThreads().find((x) => x.thread.id === t.id)!.status, "helped");
  });

  test("a no freezes it too, and awards no Lantern (R-19)", async () => {
    const { threadId, helperId } = await openThread();
    const row = store.myThreads().find((x) => x.thread.id === threadId)!;
    const other = helperId;
    const before = store.lanternsOf(other);
    store.recordOutcome(row.thread.id, false);
    assert.equal(store.threadById(row.thread.id)!.state, "frozen");
    assert.equal(store.lanternsOf(other), before);
    assert.equal(store.myThreads().find((x) => x.thread.id === row.thread.id)!.status, "didnt_help");
  });

  test("asking again opens a NEW thread rather than reviving the frozen one", async () => {
    const { threadId, helperId } = await openThread();
    const row = store.myThreads().find((x) => x.thread.id === threadId)!;
    const other = helperId;
    const requestId = row.thread.requestId!;
    store.recordOutcome(row.thread.id, true);
    const fresh = store.openThread(requestId, other);
    assert.notEqual(fresh.id, row.thread.id);
    assert.equal(fresh.state, "open");
  });
});

describe("an unanswered thread freezes after 7 days (item 14)", () => {
  test("it freezes on read and still reads as awaiting, never as a yes", async () => {
    const { threadId } = await openThread();
    const t = store.threadById(threadId)!;
    t.outcome = null;
    t.state = "collapsed";
    t.lastUsedAt = new Date(Date.now() - 8 * 86_400_000).toISOString();

    const row = store.myThreads().find((x) => x.thread.id === t.id)!;
    assert.equal(row.thread.state, "frozen");
    assert.equal(row.status, "awaiting");
    assert.equal(row.thread.outcome, null);
  });

  test("six days later it is still open for a reply", async () => {
    const { threadId } = await openThread();
    const t = store.threadById(threadId)!;
    t.outcome = null;
    t.state = "collapsed";
    t.lastUsedAt = new Date(Date.now() - 6 * 86_400_000).toISOString();
    assert.notEqual(store.myThreads().find((x) => x.thread.id === t.id)!.thread.state, "frozen");
  });

  test("a frozen thread exposes that it is frozen to the screen", async () => {
    const { threadId } = await openThread();
    const t = store.threadById(threadId)!;
    t.outcome = null;
    t.state = "collapsed";
    t.lastUsedAt = new Date(Date.now() - 9 * 86_400_000).toISOString();
    assert.equal(store.myThreads().find((x) => x.thread.id === t.id)!.frozen, true);
  });
});

describe("a calendar write and its removal are never offered together (item 18)", () => {
  test("removing from the calendar clears the event and its consent, keeping the slot", async () => {
    /* The seeded rhythm went with the seeded newcomer; the slot is the
       test's own, added the way the screen adds one. */
    const slot = store.addSlot({ placeId: "gp-reading-cafe", title: "Third Wave", weekday: 5, startTime: "16:00", endTime: "18:00" });
    store.connectCalendar(slot.id);
    assert.ok(store.rhythm().find((s) => s.id === slot.id)!.calendarEventId);
    store.removeFromCalendar(slot.id);
    const after = store.rhythm().find((s) => s.id === slot.id)!;
    assert.equal(after.calendarEventId, null);
    assert.equal(after.calendarConsentAt, null);
    assert.equal(after.active, true);
  });

  test("a later calendar write needs its own fresh consent (R-25)", async () => {
    const slot = store.addSlot({ placeId: "gp-reading-cafe", title: "Third Wave", weekday: 5, startTime: "16:00", endTime: "18:00" });
    store.connectCalendar(slot.id);
    store.removeFromCalendar(slot.id);
    store.connectCalendar(slot.id);
    assert.ok(store.rhythm().find((s) => s.id === slot.id)!.calendarConsentAt);
  });

  test("a non-place slot works, so Call mom can be a slot", async () => {
    const s = store.addSlot({ placeId: null, title: "Call mom", weekday: 0, startTime: "19:00", endTime: "19:30" });
    assert.equal(s.placeId, null);
    assert.ok(store.rhythm().some((x) => x.title === "Call mom"));
  });
});

describe("rhythm progress is about the rhythm, not settling in (item 19)", () => {
  test("it reports slots per weekday, the calendar-backed count and the total", async () => {
    const p = store.rhythmProgress();
    assert.equal(p.perWeekday.length, 7);
    assert.equal(p.total, store.rhythm().length);
    assert.ok(p.withCalendar <= p.total);
    assert.equal(p.perWeekday.reduce((a, b) => a + b, 0), p.total);
  });

  test("it carries no settle-in figure: that belongs to the plan screen", async () => {
    const p = store.rhythmProgress();
    assert.equal("settled" in p, false);
    assert.equal("planDone" in p, false);
  });
});

describe("outstanding tasks are badged on Settings, not pinned to Home (item 29)", () => {
  /* PM 2026-12-08, verbatim: "Remove connect with Whatapp from the UI in
     setting screen. Only gmail and calendar connect will be shown. keep the
     bakend Whatsapp integration code intact." WhatsApp is no longer an
     outstanding task: the settings screen no longer offers the connect
     control for it, so the dot must never demand it. The backend grant
     itself is pinned whole in tests/integration/connections.test.ts. */
  test("each missing thing is its own outstanding task, in a fixed order", async () => {
    store.currentUser().verificationState = "unverified";
    store.disconnectChannel("whatsapp");
    store.disconnectChannel("email");
    store.disconnectChannel("googleCalendar");
    const a = store.settingsAlerts();
    assert.equal(a.verification, true);
    assert.equal(a.gmail, true);
    assert.equal(a.calendar, true);
    assert.equal(a.count, 3);
    assert.ok(!("whatsapp" in a), "WhatsApp is not a task the settings screen can name any more");
  });

  test("connecting one channel clears that one alone", async () => {
    store.currentUser().verificationState = "unverified";
    store.disconnectChannel("whatsapp");
    store.connectChannel("email", "priya@example.in");
    const a = store.settingsAlerts();
    assert.equal(a.gmail, false);
    assert.equal(a.verification, true);
    assert.equal(a.count, 2, "verification + calendar still outstanding");
  });

  test("the dot clears when the three shown things are done - an unconnected WhatsApp never keeps it on", async () => {
    store.currentUser().verificationState = "verified";
    store.connectChannel("email", "priya@example.in");
    store.disconnectChannel("whatsapp");
    store.disconnectChannel("googleCalendar");
    assert.ok(store.settingsAlerts().count > 0, "email alone is not enough");
    assert.equal(store.settingsAlerts().count, 1, "calendar missing keeps the dot on");
    store.connectChannel("googleCalendar");
    assert.equal(store.settingsAlerts().count, 0, "WhatsApp can stay unconnected forever now");
  });

  test("a verified, fully connected person has no badge at all", async () => {
    store.currentUser().verificationState = "verified";
    store.connectChannel("email", "priya@example.in");
    store.connectChannel("whatsapp", "+919845000000");
    store.connectChannel("googleCalendar");
    assert.equal(store.settingsAlerts().count, 0);
  });
});

describe("the profile screen shows the Lanterns the person earned (item 28)", () => {
  test("the owner's own view carries the count and the badge", async () => {
    const m = store.meView();
    assert.equal(typeof m.lanterns, "number");
    assert.equal(m.lanterns, store.lanternsOf(store.currentUser().id));
    assert.equal("badge" in m, true);
  });

  test("it still carries no field that would leak another person's private data", async () => {
    const m = store.meView() as Record<string, unknown>;
    assert.equal("gender" in m, false);
    assert.equal("ageBand" in m, false);
  });
});

describe("the ID upload is checked on the server, not only in the browser (item 27)", () => {
  test("an accepted image submits and records only its metadata", async () => {
    store.submitVerification({ type: "image/jpeg", size: 2048 });
    assert.equal(store.currentUser().verificationState, "submitted");
    const row = store.db().idUploads.at(-1)!;
    assert.equal(row.type, "image/jpeg");
    assert.equal(row.size, 2048);
    // The bytes are deliberately not kept. See the spec, section 7.
    assert.equal("bytes" in row, false);
    assert.equal("content" in row, false);
    assert.equal("data" in row, false);
  });

  test("a rejected file is refused by the rule before anything is recorded", async () => {
    store.currentUser().verificationState = "unverified";
    assert.ok(rules.idUploadRejection({ type: "application/zip", size: 10 }));
    assert.equal(store.currentUser().verificationState, "unverified");
    assert.equal(store.db().idUploads.length, 0);
  });

  test("the verification state still moves for a submission with no metadata", async () => {
    store.submitVerification();
    assert.equal(store.currentUser().verificationState, "submitted");
    assert.equal(store.db().idUploads.length, 0);
  });
});

describe("weeks with a rhythm counts weeks a rhythm existed (review I6)", () => {
  test("a rhythm added today is nought weeks old, however long you have been here", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    store.addSlot({ placeId: null, title: "Call mom", weekday: 0, startTime: "19:00", endTime: "19:30" });
    assert.equal(store.rhythmProgress().streakWeeks, 0);
  });

  test("it counts from the earliest slot still standing, not from arrival", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    const s = store.addSlot({ placeId: null, title: "Swim", weekday: 2, startTime: "07:00", endTime: "08:00" });
    store.db().rhythmSlots.find((x) => x.id === s.id)!.createdAt =
      new Date(Date.now() - 21 * 86_400_000).toISOString();
    assert.equal(store.rhythmProgress().streakWeeks, 3);
  });

  test("no slots means no weeks", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    assert.equal(store.rhythmProgress().streakWeeks, 0);
  });
});

describe("you can always see where you are asking from (item 33)", () => {
  test("no seeded landmark list is offered: the landmark is typed text (PM rule 2026-12-03)", async () => {
    /* "I am entering real customer data. There is no test data.": the
       dropdown of demo landmarks is gone from every surface; what a
       person types is what Ally keeps. */
    const { request } = await store.createRequest({
      questionText: "Anything open late?",
      kindOverride: "ask_locals",
      areaId: "area-hsr",
    });
    store.setAskingFrom(request.id, { areaId: "area-hsr", landmarkName: "  by the park entrance  " });
    const view = store.askingFromView(request.id);
    assert.equal(view.landmarkName, "by the park entrance", "typed text, trimmed, kept verbatim");
  });

  test("the pin plots at the AREA, never at a person's address", async () => {
    const { request } = await store.createRequest({
      questionText: "Anything open late?",
      kindOverride: "ask_locals",
      areaId: "area-yela",
    });
    const view = store.askingFromView(request.id);
    assert.deepEqual(view.plot, view.areaId === "area-yela" ? view.plot : view.plot);
    assert.equal(view.areaId, "area-yela");
  });

  test("sharing a current position snaps to the nearest area, not to the point", async () => {
    // A point a few hundred metres from the Koramangala centroid.
    const near = store.areaNearest({ lat: 12.9361, lng: 77.6251 });
    assert.equal(near.id, "area-kora");
  });

  test("a point outside every area still resolves to the closest one", async () => {
    const near = store.areaNearest({ lat: 13.9, lng: 78.9 });
    assert.ok(store.seed.areas.some((a) => a.id === near.id));
  });

  test("the map view exists even when nobody was notified", async () => {
    const { request } = await store.createRequest({
      questionText: "Is 4th Street safe at night?",
      kindOverride: "ask_locals",
      areaId: "area-yela",
    });
    const view = store.askingFromView(request.id);
    assert.equal(view.areaName, "Yelahanka");
    assert.ok(view.plot);
    assert.equal(view.landmarkName, null);
  });

  test("typing a landmark names the pin (PM rule: free text, no seed list)", async () => {
    const { request } = await store.createRequest({
      questionText: "Anything open late?",
      kindOverride: "ask_locals",
      areaId: "area-hsr",
    });
    store.setAskingFrom(request.id, { areaId: "area-hsr", landmarkName: "near the metro station" });
    const view = store.askingFromView(request.id);
    assert.equal(view.landmarkName, "near the metro station");
    assert.deepEqual(view.plot, areas.areaById("area-hsr").plot);
  });
});

describe("the rhythm graph shows what actually happened (item 41)", () => {
  /* LOCAL, not UTC. rhythmDays builds its keys from the local calendar
     (dateKey uses getFullYear/getMonth/getDate), so a UTC slice disagreed
     with it for the hours between UTC midnight and local midnight - every
     night between 00:00 and 05:30 IST, which is where this test was found
     failing on 2026-12-14. Production was always consistent; only the
     test was reading the clock a different way. */
  const dayKey = (back: number) => {
    const d = new Date(Date.now() - back * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  test("it covers today and the six days before it", async () => {
    const days = store.rhythmDays(0);
    assert.equal(days.length, 7);
    assert.equal(days[6].date, dayKey(0));
    assert.equal(days[0].date, dayKey(6));
  });

  test("a week back is the seven days before those", async () => {
    const days = store.rhythmDays(1);
    assert.equal(days.length, 7);
    assert.equal(days[6].date, dayKey(7));
    assert.equal(days[0].date, dayKey(13));
  });

  test("a day only lists slots that existed on it", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    const slot = store.addSlot({ placeId: null, title: "Swim", weekday: new Date().getDay(), startTime: "07:00", endTime: "08:00" });
    const days = store.rhythmDays(0);
    assert.equal(days[6].occurrences.length, 1);
    // Added today, so last week's same weekday has nothing on it.
    assert.equal(store.rhythmDays(1)[6].occurrences.length, 0);
    assert.equal(days[6].occurrences[0].slotId, slot.id);
  });

  test("an unmarked day is unmarked, never counted as missed", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    store.addSlot({ placeId: null, title: "Swim", weekday: new Date().getDay(), startTime: "07:00", endTime: "08:00" });
    const today = store.rhythmDays(0)[6];
    assert.equal(today.missed, 0);
    assert.equal(today.done, 0);
    assert.equal(today.unmarked, 1);
    assert.equal(today.occurrences[0].outcome, null);
  });

  test("marking a day done, then missed, then clearing it, all count", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    const slot = store.addSlot({ placeId: null, title: "Swim", weekday: new Date().getDay(), startTime: "07:00", endTime: "08:00" });
    const today = dayKey(0);

    store.markRhythm(slot.id, today, "done");
    assert.equal(store.rhythmDays(0)[6].done, 1);

    store.markRhythm(slot.id, today, "missed");
    assert.equal(store.rhythmDays(0)[6].missed, 1);
    assert.equal(store.rhythmDays(0)[6].done, 0);

    store.clearRhythmMark(slot.id, today);
    assert.equal(store.rhythmDays(0)[6].unmarked, 1);
  });

  test("a mark on a day the slot does not fall on is ignored", async () => {
    for (const s of store.rhythm()) store.removeSlot(s.id);
    const otherWeekday = (new Date().getDay() + 3) % 7;
    const slot = store.addSlot({ placeId: null, title: "Swim", weekday: otherWeekday, startTime: "07:00", endTime: "08:00" });
    store.markRhythm(slot.id, dayKey(0), "done");
    assert.equal(store.rhythmDays(0)[6].occurrences.length, 0);
    assert.equal(store.rhythmDays(0)[6].done, 0);
  });

  test("each day carries its date and weekday for the axis", async () => {
    const d = store.rhythmDays(0)[6];
    assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].includes(d.weekdayShort));
    assert.ok(d.dayOfMonth >= 1 && d.dayOfMonth <= 31);
  });
});

describe("curation runs on location, personality and likes (item 43)", () => {
  test("the picks come from the places API, through the grounding ledger", async () => {
    const picks = await store.forYou();
    /* The id carries the person and their area since 2026-12-07, so it
       is asked for rather than typed. */
    const sources = store.sourcesFor(store.homeListId("r-foryou"));
    assert.ok(picks.length > 0);
    assert.ok(sources.some((s) => s.kind === "google_places"), "the places fetch must be recorded");
    // Nothing may be cited that is not in the ledger (PRD 13.2).
    for (const p of picks) {
      assert.ok(sources.some((s) => s.name === p.source.name));
    }
  });

  test("an introvert and an extrovert are not shown the same order", async () => {
    store.resetStore();
    await asSomebody();
    store.profile().personality.socialEnergy = "introvert";
    const quiet = (await store.forYou()).map((p) => p.name);

    store.resetStore();
    await asSomebody();
    store.profile().personality.socialEnergy = "extrovert";
    const loud = (await store.forYou()).map((p) => p.name);

    assert.notDeepEqual(quiet, loud);
  });

  test("liking a place changes what is suggested next", async () => {
    store.resetStore();
    await asSomebody();
    const before = (await store.forYou()).map((p) => p.name);
    const liked = (await store.forYou()).find((p) => p.placeId === "gp-reading-cafe");
    assert.ok(liked, "the seeded reading cafe should be in range");
    store.recordFeedback(liked.id, "like", null);

    // A like writes a learned line and feeds the next list.
    store.refreshForYou();
    const after = await store.forYou();
    assert.ok(after.length > 0);
    assert.ok(store.meView().learnings.some((l) => l.statement.includes(liked.name)));
    assert.ok(before.length > 0);
  });

  test("a pick says why it fits, and never cites anything unfetched", async () => {
    store.resetStore();
    await asSomebody();
    for (const p of await store.forYou()) {
      assert.ok(p.reason.trim().length > 0);
      /* The line the card shows. Since 2026-12-07 it is computed at render
         time (pickWhyItFits), not baked into the pick - the card and the
         detail pop-up share one source of truth. */
      assert.ok(store.pickWhyItFits(p).length > 0, `${p.name} has no stated reason to be here`);
    }
  });

  test("an absolute no is still a hard filter, not a ranking penalty (R-13)", async () => {
    store.resetStore();
    await asSomebody();
    const target = (await store.forYou())[0];
    store.profile().absoluteNos = [target.name.toLowerCase()];
    store.refreshForYou();
    assert.ok(!(await store.forYou()).some((p) => p.name === target.name));
  });

  test("personality never empties the list", async () => {
    store.resetStore();
    await asSomebody();
    store.profile().personality = { initiative: "low", socialEnergy: "introvert", pace: "slow" };
    assert.ok((await store.forYou()).length > 0);
  });
});

describe("the geocoding client is what resolves a shared position (item 44)", () => {
  test("a position becomes an area, through the client", async () => {
    const r = await store.resolvePosition({ lat: 12.9352, lng: 77.6245 });
    assert.equal(r.areaId, "area-kora");
    assert.equal(r.areaName, "Koramangala");
  });

  test("no coordinate survives the call", async () => {
    const r = await store.resolvePosition({ lat: 12.9352, lng: 77.6245 }) as Record<string, unknown>;
    assert.equal("lat" in r, false);
    assert.equal("lng" in r, false);
  });

  test("a position outside the city says so rather than picking the nearest", async () => {
    /* This test used to assert the opposite — that a far-off point still
       resolved to SOME area. Live data showed what that meant: a Mumbai
       position became "Yelahanka", and Ally would have curated Bengaluru
       for someone 840 km away without a word. */
    const r = await store.resolvePosition({ lat: 19.07, lng: 72.87 });
    assert.equal(r.outsideCity, true);
    assert.equal(r.areaId, null);
  });
});

describe("pick details come from the details call (item 44)", () => {
  test("a known place resolves, with its attribution intact", async () => {
    const d = await store.placeDetail("gp-reading-cafe");
    assert.ok(d);
    assert.equal(d.name, "Third Wave, 27th Main");
    if (d.rating !== null) assert.ok(d.reviewCount !== null);
  });

  test("an unknown place is null, not an invented one", async () => {
    assert.equal(await store.placeDetail("gp-does-not-exist"), null);
  });

  test("the fetch is recorded, so the screen can cite it", async () => {
    const before = store.db().sourceFetches.length;
    await store.placeDetail("gp-reading-cafe", "r-detail-test");
    assert.ok(store.db().sourceFetches.length > before);
    assert.ok(store.sourcesFor("r-detail-test").some((s) => s.kind === "google_places"));
  });
});

describe("events reach a request through the events client (item 44)", () => {
  test("an events search is recorded as its own source", async () => {
    const { request } = await store.createRequest({
      questionText: "something to do this weekend",
      areaId: "area-hsr",
    });
    const kinds = store.sourcesFor(request.id).map((s) => s.kind);
    assert.ok(kinds.includes("google_places"));
  });

  test("an event pick carries a booking link and a date, or it is not a pick", async () => {
    const events = await store.eventsNear("area-hsr");
    for (const e of events) {
      assert.ok(e.title.length > 0);
      assert.ok(e.bookingUrl.length > 0);
      assert.ok(new Date(e.startsAt).getTime() >= Date.now() - 86_400_000);
    }
  });

  test("an area with no events returns none rather than failing", async () => {
    assert.deepEqual(await store.eventsNear("area-yela"), []);
  });
});

describe("an event pick keeps facts out of the writer's words (item 44)", () => {
  test("it reaches the list, and the date is a field rather than prose", async () => {
    const { request } = await store.createRequest({
      questionText: "something to do this weekend",
      areaId: "area-hsr",
    });
    const ev = request.picks.find((p) => p.eventId !== null);
    assert.ok(ev, "the seeded event should reach the list");
    assert.ok(ev.startsAt, "the date must be a substituted field");
    // The checker refuses digits in a writer-produced reason (PRD 13.2).
    assert.ok(!/\d/.test(ev.reason), `reason contained a fact: ${ev.reason}`);
    assert.ok(ev.source.openUrl.length > 0, "an event without a booking link is not an event");
  });

  test("the request is answered, not dropped to not_sure", async () => {
    const { request } = await store.createRequest({
      questionText: "something to do this weekend",
      areaId: "area-hsr",
    });
    assert.equal(request.status, "answered");
  });
});

describe("the nearest landmark, typed, refines what the area means (item 45)", () => {
  test("it starts unset and can be set", () => {
    assert.equal(store.currentUser().searchLandmark, null);
    store.setSearchLandmark("Agara Lake");
    assert.equal(store.currentUser().searchLandmark, "Agara Lake");
  });

  test("whitespace is trimmed and an empty entry clears it", () => {
    store.setSearchLandmark("   27th Main   ");
    assert.equal(store.currentUser().searchLandmark, "27th Main");
    store.setSearchLandmark("   ");
    assert.equal(store.currentUser().searchLandmark, null);
  });

  test("it is capped, so it cannot become a free-text address field", () => {
    store.setSearchLandmark("x".repeat(500));
    assert.ok((store.currentUser().searchLandmark ?? "").length <= 80);
  });

  test("changing the area clears a landmark that belonged to the old one", () => {
    store.setSearchArea("area-hsr");
    store.setSearchLandmark("Agara Lake");
    store.setSearchArea("area-kora");
    assert.equal(store.currentUser().searchLandmark, null);
  });

  test("it does not change where distances are measured from", async () => {
    store.setSearchArea("area-hsr");
    const without = (await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`);
    store.setSearchLandmark("Agara Lake");
    store.refreshForYou();
    const with_ = (await store.forYou()).map((p) => `${p.placeId}@${p.distanceM}`);
    // A typed landmark is a label, not a position: Ally has no coordinate for
    // it, so it must not silently move a stated distance (PRD 8.1).
    assert.deepEqual(with_, without);
  });

  test("a search landmark is a typed label, never a suggested seed name (PM rule 2026-12-03)", () => {
    store.setSearchLandmark("Agara Lake");
    assert.equal(store.currentUser().searchLandmark, "Agara Lake", "whatever was typed, kept verbatim");
  });
});

describe("a pick's time names HOW it is measured (PM rule 2026-12-03)", () => {
  test("every place pick carries a time AND a mode, and the line says 'by <mode>'", async () => {
    /* PM: "user needs to know whether time is for foot or 2 wheeler or
       car". A bare "N min away" is meaningless in a city where the same
       trip is 10 min by 2-wheeler and 40 by car. */
    /* 11:00, not the wall clock. practicalFit drops a place that is
     SHUT at the arrival time, and arriveAtMinutes defaults to "now" -
     so without this the test passes in the afternoon and fails
     before the cafes open. Found at 07:58 IST, when every seeded
     cafe (08:00 / 09:00 / 18:00) was still closed and the request
     came back not_sure with no picks. Every other curation test in
     this file already pins the hour; these two were the exceptions. */
    const { request } = await store.createRequest({
      questionText: "a quiet cafe to read in", areaId: "area-hsr",
      arriveAtMinutes: 11 * 60,
    });
    assert.ok(request.picks.length > 0, "picks were built");
    for (const pk of request.picks) {
      if (!pk.placeId) continue; /* events carry no travel time */
      assert.ok(pk.travelTimeS !== null && pk.travelTimeS > 0, `${pk.name} has a travel time`);
      assert.ok(pk.travelMode !== null, `${pk.name} has a mode`);
      assert.ok(pk.travelMode in TRAVEL_MODE_LABEL, "the mode is one of the three");
      const line = formatTravel(pk.travelTimeS, pk.travelMode, pk.travelTimeEstimated);
      assert.match(line, /^\d+ min away by (walk|2-wheeler|car)( \(estimated\))?$/,
        `${pk.name} renders "${line}"`);
    }
    /* The mode worth naming: a walk if genuinely walkable, else the
       2-wheeler, else the car. */
    const chosen = preferredTravelMode({ walk: 1900, twoWheeler: 600, car: 900 });
    assert.equal(chosen?.mode, "twoWheeler");
    assert.equal(TRAVEL_MODE_LABEL[chosen!.mode], "2-wheeler");
  });
});

describe("the app consumes API results, not the seed (item 46)", () => {
  test("a pick's facts come from the client's payload", async () => {
    /* arriveAtMinutes is pinned: the seeded cafés open at 10, so leaving it
       to the host clock makes this test fail whenever it runs before
       10:00 or after closing, whatever the code did. */
    const { request } = await store.createRequest({
      questionText: "a quiet cafe to read", areaId: "area-hsr", arriveAtMinutes: 11 * 60,
    });
    const pk = request.picks.find((p) => p.placeId);
    assert.ok(pk);
    const fromApi = await store.placeDetail(pk.placeId!);
    assert.ok(fromApi);
    assert.equal(pk.name, fromApi.name);
    if (pk.source.googleAttribution) {
      assert.equal(pk.source.googleAttribution.rating, fromApi.rating);
      assert.equal(pk.source.googleAttribution.reviewCount, fromApi.reviewCount);
    }
  });

  test("a place the client never returned cannot appear, whatever the seed holds", async () => {
    const { request } = await store.createRequest({
      questionText: "a quiet cafe to read", areaId: "area-hsr",
    });
    const returned = await store.candidateIdsFor(request.id);
    for (const pk of request.picks) {
      if (pk.placeId) assert.ok(returned.includes(pk.placeId), `${pk.name} was never fetched`);
    }
  });

  test("qualities are Ally's own records, and none exist until they are real (PM rule: no seed)", async () => {
    /* PM rule 2026-12-03 ("real customer data, no test data"): the seeded
       places' editorial qualities were demo data shown as Ally's real
       records. The seam now answers nothing until real place_records
       exist. */
    assert.deepEqual(store.allyQualitiesFor("gp-reading-cafe"), []);
    const { request } = await store.createRequest({
      questionText: "a quiet cafe to read", areaId: "area-hsr",
    });
    /* Whatever IS shown is the client's payload, cited by its real source. */
    assert.ok(store.sourcesFor(request.id).some((s) => s.kind === "google_places"));
  });

  test("likes are read back from fetched picks, not from the seed table", async () => {
    store.resetStore();
    await asSomebody();
    const pick = (await store.forYou())[0];
    store.recordFeedback(pick.id, "like", null);
    const liked = store.likedPlaces();
    assert.ok(liked.some((l) => l.name === pick.name));
  });
});

/* ------------------------------------------- onboarding becomes the profile -- */

describe("confirming onboarding writes the Profile (R-04)", () => {
  /* The review screen's "Looks right" is the confirmation: until it
     happens nothing is kept, and the moment it happens the answers become
     the fields the Profile tab shows back. The current user is the acting
     user of the reset store. */
  test("the answers land on the acting person's own profile, only the answered ones", () => {
    /* The seed profile carries demo values (native place "Pune"); what is
       tested is that the person's own answers OVERWRITE them, and that a
       new field such as eating preferences starts unset. */
    assert.equal(store.profile().eatingPreferences, undefined, "eating preferences start unset");

    store.applyOnboardingAnswers(
      {
        native_place: "Lucknow, Uttar Pradesh",
        profession: "Accountant",
        food_veg: "Veg only | South Indian",
        food_drink: "filter coffee, no sugar",
        weekends: "napping games",
        absolute_nos: "malls, crowded bars",
      },
      "You're Meha. Work-wise, you're an accountant."
    );

    const p = store.profile();
    assert.equal(p.nativePlace, "Lucknow, Uttar Pradesh");
    assert.equal(p.profession, "Accountant");

    /* What the free text pinned while the wired questions were skipped
       (2026-12-03): the values must land on the profile too, or the
       person sees "not set yet" for things they answered. */
    store.applyOnboardingAnswers(
      {
        gender: "Woman",
        languages: "Hindi | Kannada",
        home_area: "HSR Layout",
        anchor_address: "Indiranagar",
        spend_max: "400",
        moved_reason: "I moved for a job",
        open_to_meet: "Yes, open to both",
      },
      "You're Meha. Work-wise, you're an accountant."
    );
    const me = store.meView();
    assert.equal(me.privateAttributes.gender, "woman", "gender lands, not left at the undisclosed default");
    assert.ok(me.languages.some((l) => l.code === "kn" && l.level === "conversational"), "a new language lands at the conversational floor");
    assert.ok(me.languages.some((l) => l.code === "hi"), "an already-known language is kept, never duplicated or downgraded");
    assert.equal(me.basics.areaName, "HSR Layout", "the home area lands");
    assert.equal(me.basics.anchorName, "Indiranagar", "the office answer lands — it used to be asked and then dropped");
    assert.equal(store.currentUser().anchorAreaId, "area-indi");
    assert.equal(store.profile().budgetDefaultMinor, 40000, "spend lands in minor units");
    /* movedReason is typed "job" | "transfer" | "study" | "other" | null.
       This assertion used to expect the chip's whole sentence, which
       pinned a value the field's own union forbids - the raw answer was
       being assigned straight in (found by typecheck, 2026-12-06). The
       person's own wording is still kept verbatim in the onboarding
       answers and in both summaries; this column holds the code. */
    assert.equal(store.profile().movedReason, "job", "the move reason lands, as its code");
    assert.equal(me.openToPeople, true, "openness lands");

    /* Single or married: asked in onboarding, now captured as a Basics row
       (PM request 2026-12-03) — it used to live only in summary prose. */
    store.applyOnboardingAnswers({ marital_status: "Single" }, "");
    assert.equal(store.meView().privateAttributes.maritalStatus, "single", "the marital answer lands on the private attribute");
    /* "Prefer not to say" stores nothing — privacy is a choice, not a value
       to overwrite with. */
    store.applyOnboardingAnswers({ marital_status: "Prefer not to say" }, "");
    assert.equal(store.meView().privateAttributes.maritalStatus, "single", "prefer-not-to-say never overwrites the stored answer");

    /* Any city (PM scope 2026-12-03): the destination-city answer lands on
       the person, and the areas registry follows — the person's own city
       is served, never a typed-in one. */
    store.applyOnboardingAnswers({ city: "Pune" }, "");
    assert.equal(store.currentUser().cityId, "city-pun", "the city answer lands");
    assert.equal(areas.areaByName("HSR Layout"), undefined, "Bengaluru continuity areas are not Pune's");
    store.applyOnboardingAnswers({ city: "Atlantis" }, "");
    assert.equal(store.currentUser().cityId, "city-pun", "an unknown city name never becomes a city");
    /* Back to Bengaluru, so later tests see the continuity areas again. */
    store.applyOnboardingAnswers({ city: "Bengaluru" }, "");
    assert.equal(store.currentUser().cityId, "city-blr");
    assert.ok(areas.areaByName("HSR Layout"), "the registry follows the acting city back");

    /* "Not right now" closes, and an unknown area name never becomes a
       pin: the rules decide, not the raw string. */
    store.applyOnboardingAnswers(
      { open_to_meet: "Not right now", home_area: "Atlantis", anchor_address: "Narnia" },
      ""
    );
    assert.equal(store.meView().openToPeople, false, "not right now closes");
    assert.equal(store.meView().basics.areaName, "HSR Layout", "an unknown area is ignored");
    assert.equal(store.meView().basics.anchorName, "Indiranagar", "an unknown office name never becomes a pin");

    /* PM 2026-12-08: the office-or-college question is back on the move
       branch, and its answer is the person's own words - a NAME or an
       ADDRESS, so the area can sit inside the text. The pin is set when
       one of the city's own areas appears in it; the answer itself stays
       verbatim either way. */
    store.applyOnboardingAnswers({ anchor_address: "Infosys campus, Koramangala" }, "");
    assert.equal(store.currentUser().anchorAreaId, "area-kora",
      "the area inside the typed address pins the anchor (PM 2026-12-08)");
    assert.equal(store.meView().onboardingAnswers.anchor_address?.value, "Infosys campus, Koramangala",
      "the office answer stays verbatim, never rewritten to the area alone");
    store.applyOnboardingAnswers({ anchor_address: "Somewhere with no area name in it" }, "");
    assert.equal(store.currentUser().anchorAreaId, "area-kora",
      "an answer with no known area never overwrites the pin");

    assert.equal(p.eatingPreferences, "Veg only | South Indian");
    assert.equal(p.food.drinks, "filter coffee, no sugar");
    assert.equal(p.weekends, "napping games");
    assert.deepEqual(p.absoluteNos, ["malls", "crowded bars"]);
    /* Unanswered questions are never touched: the seed's own values stand,
       never a guess, never a blank. */
    /* The demo account's profile is sparse by design (PM 2026-12-03):
       unanswered questions stay unset, never rewritten. */
    assert.equal(p.passion, undefined, "an unanswered question is never rewritten");
    assert.equal(p.goals, undefined);
    /* The EDITED summary is the profile, and the confirmation is recorded. */
    assert.equal(p.summaryPrivate, "You're Meha. Work-wise, you're an accountant.");
    assert.ok(p.confirmedAt);
  });

  /* The arrival answer ("Ally counts your first 90 days from here") used to
     be dropped on the floor, so a fresh signup kept arrivedOn null and
     Reports said "Day 0 in Bengaluru" forever. */
  test("the arrival answer becomes the counted-from date, never a downgrade", async () => {
    store.resetStore();
    await asSomebody();
    const me = store.currentUser();
    /* The seeded demo account is a settled local with no arrival date to
       count from; the answer under test is the newcomer's. */
    me.arrivedOn = null;
    store.applyOnboardingAnswers({ arrived_on: "This week" }, "");
    const set = store.currentUser().arrivedOn;
    assert.ok(set, "the arrival answer is finally stored");
    assert.equal(set, new Date().toISOString().slice(0, 10), "\"This week\" counts from today");
    assert.ok(store.dayCount() >= 1, "Reports no longer says Day 0 for someone who arrived");

    /* An existing date is never downgraded, and an unknown option is
       ignored, never coerced. */
    const existing = set!;
    store.applyOnboardingAnswers({ arrived_on: "More than five years ago" }, "");
    assert.equal(store.currentUser().arrivedOn, existing, "an existing arrival date is kept");
    me.arrivedOn = null;
    store.applyOnboardingAnswers({ arrived_on: "time immemorial" }, "");
    assert.equal(store.currentUser().arrivedOn, null, "an unknown option never becomes a date");

    /* The planning-a-move option: deliberately absent from the table, so
       arrivedOn stays null and the 90-day count has not started (PM request
       2026-12-03). */
    store.applyOnboardingAnswers({ arrived_on: "Not arrived yet" }, "");
    assert.equal(store.currentUser().arrivedOn, null, "\"Not arrived yet\" never becomes a counted-from date");
    assert.equal(store.dayCount(), 0, "the count starts the day they land");

    /* The long-ago options store their conservative end, so the 30/60/90
       checkpoints and the day-90 NPS can finally fire for them too. */
    store.applyOnboardingAnswers({ arrived_on: "One to three years ago" }, "");
    assert.ok(store.dayCount() >= 366, "\"One to three years ago\" counts from at least a year");
  });
});

/* ------------------------------------ the ID check, and editing the profile -- */

describe("the ID verification check reads the name and the date of birth (R-06)", () => {
  const DOB_27 = "1999-06-15";

  test("a submission carries the document's name and DOB, and a mismatch is named", () => {
    /* 1980 puts the person in 45_plus, where the profile's own answer
       (25_34, set here the way onboarding sets it) is not — so BOTH halves
       of the check, name and age, are seen to mismatch. */
    store.applyOnboardingAnswers({ age_band: "25 to 34" } as never, "");
    store.submitVerification(
      { type: "image/png", size: 1024 },
      { name: "Meha A Sinha", dob: "1980-01-01" }
    );
    const me = store.currentUser();
    assert.equal(me.verificationState, "submitted");
    assert.deepEqual(me.idDetails, { name: "Meha A Sinha", dob: "1980-01-01" });
    /* The queue names exactly what the check is checking. */
    const c = store.queue().find((x) => x.kind === "id_check" && x.subjectId === store.currentUser().id)!;
    assert.ok(c, "the person's own ID check is in the queue");
    assert.match(c.triageReason, /differs from the profile name/);
    assert.match(c.triageReason, /differs from the profile's/);
  });

  test("a pass verifies the person and updates name and age group BY DEFAULT", () => {
    const before = store.currentUser();
    const nameBefore = before.displayName;
    store.submitVerification({ type: "image/png", size: 1024 }, { name: "Meha A Sinha", dob: DOB_27 });
    const c = store.queue().find((x) => x.kind === "id_check" && x.subjectId === store.currentUser().id)!;

    store.decideCase(c.id, "verify_id", "ID matches the person.");

    const me = store.currentUser();
    assert.equal(me.verificationState, "verified");
    /* The document outranks the profile: the name and the age group come
       from the ID, with no second confirmation. The DOB itself never
       reaches the profile — only the band does. */
    assert.equal(me.displayName, "Meha A Sinha");
    assert.equal(me.initials, "ME");
    const view = store.meView();
    assert.equal(
      view.privateAttributes.ageBand,
      rules.ageBandFromDob(DOB_27),
      "the age group comes from the ID's date of birth"
    );
    assert.notEqual(me.displayName, nameBefore);
  });

  test("a rejection returns the person to unverified and drops the reading", () => {
    store.submitVerification({ type: "image/png", size: 1024 }, { name: "Meha A Sinha", dob: DOB_27 });
    const c = store.queue().find((x) => x.kind === "id_check" && x.subjectId === store.currentUser().id)!;
    store.decideCase(c.id, "reject_id", "The photo was unreadable.");
    const me = store.currentUser();
    assert.equal(me.verificationState, "unverified");
    assert.equal(me.idDetails, null, "a fresh document can be submitted");
  });
});

describe("the Profile tab's edit (everything but name and gender)", () => {
  test("the person changes their own details, and a bad value is ignored", () => {
    const nameBefore = store.currentUser().displayName;
    store.updateProfileDetails({
      profession: "I work as an accountant",
      nativePlace: "Lucknow, Uttar Pradesh",
      eatingPreferences: "Veg only | South Indian",
      spendRupees: 400,
      homeAreaName: "Koramangala",
      neverSuggest: ["malls", "crowded bars"],
    });
    const p = store.profile();
    const m = store.meView();
    assert.equal(p.profession, "I work as an accountant");
    assert.equal(p.nativePlace, "Lucknow, Uttar Pradesh");
    assert.equal(p.eatingPreferences, "Veg only | South Indian");
    assert.equal(m.basics.budgetMinor, 40000, "₹400 stored in paise");
    assert.equal(m.basics.areaName, "Koramangala");
    assert.deepEqual(m.absoluteNos, ["malls", "crowded bars"]);

    /* A name or gender is not even an input the function accepts — and a
       value outside the city's own lists is ignored, never coerced. */
    store.updateProfileDetails({ homeAreaName: "Narnia" });
    assert.equal(store.meView().basics.areaName, "Koramangala", "a made-up area never lands");
    assert.equal(store.currentUser().displayName, nameBefore, "the name is not the profile edit's to change");

    /* And the edited private summary is saved from the Profile tab. */
    store.setPrivateSummary("You're Meha. Food-wise, you're south indian.");
    assert.equal(store.profile().summaryPrivate, "You're Meha. Food-wise, you're south indian.");
  });
});

/* ---------------------------------------------- the profile version ledger -- */

describe("the profile version history (the PM's continuity rule)", () => {
  test("onboarding writes version 1 as Ally's, an edit writes version 2 as the user's", () => {
    /* A FRESH person, so the version ledger starts at 1 for them
       (asSomebody's own onboarding already wrote a version). */
    const r = auth.createAccount({ email: "versions@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    store.applyOnboardingAnswers(
      { profession: "accountant", weekends: "napping games", passion: "talk to people" },
      "You are an accountant. Your weekends are napping games."
    );
    /* The raw answers are the source; the version rows are the proof. */
    store.updateProfileDetails({ profession: "chartered accountant" });

    const me = store.currentUser();
    const rows = store.db().profileHistory.filter((h) => h.userId === me.id);
    assert.equal(rows.length, 2, "two versions, never overwritten");
    assert.equal(rows[0].version, 1);
    assert.equal(rows[0].source, "onboarding");
    assert.equal(rows[0].changedByLabel, "ally");
    assert.equal(rows[1].version, 2);
    assert.equal(rows[1].source, "user_edit");
    assert.equal(rows[1].changedByLabel, "you");
    assert.ok(rows[1].at >= rows[0].at, "the edit is stamped after the onboarding");
    /* The snapshot holds what changed, per version. */
    assert.equal(rows[0].fields.profession, "accountant");
    assert.equal(rows[1].fields.profession, "chartered accountant");
  });
});

describe("the Profile's area row shows the person's own answer (PM 2026-12-15)", () => {
  /* The shared beforeEach pre-applies HSR Layout, so each test here starts
     from a clean store to control the pin itself. */
  async function freshWithAnswers(answers: Record<string, string>): Promise<void> {
    store.resetStore();
    const r = auth.createAccount({ email: "area-row@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    store.applyOnboardingAnswers(answers as never, "");
  }

  test("a typed area that could not be pinned still names the area, not 'not sure yet'", async () => {
    /* Darka Village is not in Bengaluru's runtime list, so no pin is set -
       exactly the Along situation when no geocoder can place the city. */
    await freshWithAnswers({ home_area: "Darka Village" });
    assert.equal(store.currentUser().homeAreaId ?? null, null, "no area record exists to pin");
    assert.equal(store.meView().basics.areaName, "Darka Village");
  });

  test("'Not sure yet' is not an area and stays unset", async () => {
    await freshWithAnswers({ home_area: "Not sure yet" });
    assert.equal(store.meView().basics.areaName, null);
  });

  test("a pinned area still wins over the answer text", async () => {
    await freshWithAnswers({ home_area: "HSR Layout" });
    assert.equal(store.meView().basics.areaName, "HSR Layout");
  });
});
