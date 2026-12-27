/* The Create-chat companion flow and the locals' question email.

   PM: from the chat list, Create opens a mic-first screen; the question is
   asked on its own, with optional preference filters (gender / interest
   hashtags / optional location); the notified locals each get an email with Ally's AI summary of
   the question and can reply; the map pins show who was emailed; back from
   the map the question is locked read-only; the question lands on top of the
   chat list and surfaces again when anyone replies.

   Run: node --test tests/unit/create-chat.test.ts */

import { test, describe, beforeEach } from "node:test";
import * as rules from "../../src/frontend/lib/rules.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import * as integ from "../../src/frontend/lib/integrations/index.ts";
import { emailNotifiedLocals } from "../../src/frontend/lib/mail.ts";
import { backFromPeopleMap } from "../../src/frontend/lib/map.ts";
import { setSummaryFetcherForTests } from "../../src/frontend/lib/questionSummary.ts";

integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

const CHATS_PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats", "page.tsx"), "utf8");
const NEW_PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats", "new", "page.tsx"), "utf8");
const FORM = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats", "new", "CreateChatForm.tsx"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");
const PEOPLE_PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "requests", "[requestId]", "people", "page.tsx"), "utf8");

function asNewcomer(email: string): void {
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

beforeEach(() => {
  process.env.ALLY_DEMO_LOCALS = "1";
  store.resetStore();
});

async function setup(): Promise<void> {
  asNewcomer(`cc-${Math.random().toString(36).slice(2, 8)}@example.in`);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
  store.setSearchArea("area-hsr", 1);
}

describe("create-chat: the chat list offers Create, the screen is mic-first", () => {
  test("the chat list has a Create CTA to /chats/new", () => {
    assert.match(CHATS_PAGE, /href="\/chats\/new"[^>]*>\+ Find Company/,
      "the CTA reads Find Company (PM 2026-12-17)");
    /* ONE CTA, not two (PM 2026-12-21: "2 CTA for the same action is not
       required. Remove the long 'find company for errand' button"). The
       empty state carried a second button to the same /chats/new,
       directly under the header's - and the longer wording read like a
       different feature. States.Empty already documents the rule from
       2026-12-07: an empty state whose next step is already ON the
       screen should not send the person away from it. */
    assert.ok(!/action=\{\{ label: "Find company for an errand"/.test(CHATS_PAGE),
      "the empty state must not repeat the header's button");
    /* PM 2026-12-24: the CTA appears twice in source but in mutually
       exclusive branches - header when the list is non-empty, below the
       empty container when it is empty - so exactly one renders at a time. */
    assert.equal((CHATS_PAGE.match(/href="\/chats\/new"/g) ?? []).length, 2,
      "one CTA per branch, never two rendered at once");
    assert.match(CHATS_PAGE, /\{questions\.length > 0 && \(\s*<Link href="\/chats\/new"/,
      "header CTA only when queries exist");
  });

  test("the new screen has a mic that fills the question box, and preference chips", () => {
    assert.match(NEW_PAGE, /MicButton|CreateChatForm/);
    assert.match(FORM, /<MicButton onTranscript=/);
    assert.match(FORM, /name="question"/);
    assert.match(FORM, /name="gender"/);
    assert.match(FORM, /name="tag"/);
    assert.match(FORM, /<select[\s\S]*?name="prefAreaId"/, "location preference is a dropdown, not chips");
    assert.ok(!/chip chip-on\? : "chip"\}\n              aria-pressed=\{prefAreaId/.test(FORM), "no location chips");
    assert.ok(FORM.indexOf("<MicButton") > FORM.indexOf('name="question"'), "mic is BELOW the textbox, not at its side");
    /* PM 2026-12-24: the optional-preference hint is ALWAYS rendered -
       it used to be gated on prefCount === 0, so picking an interest made
       the line vanish and the Ask button jump up. */
    assert.doesNotMatch(FORM, /prefCount === 0/);
    assert.match(FORM, /Optional: pick who should answer/);
    assert.match(FORM, /disabled=\{!canAsk\}/, "Ask gates on the question alone");
    assert.match(FORM, /const canAsk = question\.trim\(\)\.length > 0;/, "a typed or spoken question enables Ask; preferences are optional filters");
  });

  test("the server allows an ask with no preference at all (whole-city search)", () => {
    const body = ACTIONS.split("export async function createChatAction")[1] ?? "";
    assert.ok(!/if \(gender === "any" && tags\.length === 0 && !prefAreaId\) return;/.test(body),
      "no silent refusal of a no-preference ask any more");
    const storeSrc = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    assert.match(storeSrc, /kindOverride: "company"/, "the agreed draft goes out as a company ask");
    assert.match(body, /redirect\(`\/chats\/new\?draft=\$\{draft\.id\}`\)/, "Ask stages a draft; the map waits for the agree");
    assert.match(ACTIONS, /export async function confirmChatAction/);
    const confirmBody = ACTIONS.split("export async function confirmChatAction")[1] ?? "";
    /* PM 2026-12-25: agree → My Queries (/chats) with the query listed and
       its preference pins; disagree → back to the mic screen. */
    assert.match(confirmBody, /redirect\("\/chats"\)/, "agree → Queries");
    assert.match(confirmBody, /redirect\("\/chats\/new"\)/, "disagree → back to the mic screen");
  });

  test("after Ask, the same URL with ?req= is the locked read-only view", () => {
    assert.match(NEW_PAGE, /if \(reqId\)/);
    assert.match(NEW_PAGE, /Locked once asked/);
    assert.match(NEW_PAGE, /You can&apos;t change it here/);
    assert.match(NEW_PAGE, /\/requests\/\$\{req\.id\}\/people\?from=chats/);
    assert.equal(backFromPeopleMap("chats", "r-1"), "/chats/new?req=r-1", "map back goes to the locked question");
    assert.equal(backFromPeopleMap("home", "r-1"), "/home");
  });
});

describe("create-chat: preferences filter who is notified", () => {
  test("a company ask stores prefs and the AI summary", async () => {
    await setup();
    const { request } = await store.createRequest({
      questionText: "Anyone up for grocery shopping this Saturday?",
      kindOverride: "company",
      areaId: "area-hsr",
      prefs: { gender: "women", tags: ["foodie"], areaId: "area-hsr" },
    });
    assert.deepEqual(request.prefs, { gender: "women", tags: ["foodie"], areaId: "area-hsr" });
    assert.ok(request.summary && request.summary.length > 0, "AI summary stored (fallback without a key)");
    assert.match(request.summary!, /grocery shopping/i);
  });

  test("a gender preference notifies only that gender", async () => {
    await setup();
    const { request } = await store.createRequest({
      questionText: "UPSC brainstorm buddy?",
      kindOverride: "company",
      areaId: "area-hsr",
      prefs: { gender: "women", tags: [], areaId: "area-hsr" },
    });
    const out = store.matchHelpers(request);
    assert.ok(out.notified.length > 0, "demo locals notified");
    for (const n of out.notified) {
      const g = store.db().privateAttributes.find((p) => p.userId === n.person.id)?.gender;
      assert.equal(g, "woman", "only women notified");
    }
    assert.ok(out.filteredOut.some((f) => /gender preference/.test(f.reason)), "others filtered with a reason");
  });

  test("a hashtag preference notifies only locals who share an interest", async () => {
    await setup();
    /* give one demo local a matching interest */
    const { request: warm } = await store.createRequest({
      questionText: "warm up the demo pool", kindOverride: "company", areaId: "area-hsr",
    });
    store.matchHelpers(warm);
    const pool = store.db().users.filter((u) => u.accountFlags.includes("demo-local"));
    assert.ok(pool.length >= 10);
    pool[0].interests = ["reading", "book clubs"];

    const { request } = await store.createRequest({
      questionText: "book club anyone?",
      kindOverride: "company",
      areaId: "area-hsr",
      prefs: { gender: null, tags: ["reading"], areaId: "area-hsr" },
    });
    const out = store.matchHelpers(request);
    assert.ok(out.notified.length > 0, "locals sharing the interest are notified");
    assert.ok(out.notified.every((n) => n.person.id === pool[0].id), "only the matching local");
    assert.ok(out.filteredOut.some((f) => /interests you picked/.test(f.reason)));
  });
});

describe("the AI-summary agree step before the map", () => {
  test("stage → draft with AI summary (city + personality in context) → agree creates the request with that summary", async () => {
    await setup();
    const draft = await store.stageChatDraft("grocery shopping buddy for Saturday", { gender: null, tags: ["foodie"], areaId: "area-hsr" });
    assert.ok(draft.summary.length > 0, "summary produced");
    assert.equal(store.chatDraft().id, draft.id);
    assert.equal(store.db().requests.filter((r) => !store.isHomeListRequest(r.id)).length, 0, "nothing sent before agree");
    const req = await store.confirmChatDraft();
    assert.ok(req, "agree creates the request");
    assert.equal(req!.summary, draft.summary, "the agreed summary rides on the request");
    assert.equal(store.chatDraft(), null, "draft consumed");
  });

  test("disagree drops the draft - nothing is sent", async () => {
    await setup();
    await store.stageChatDraft("UPSC brainstorm buddy", { gender: "women", tags: ["reading"], areaId: null });
    store.dropChatDraft();
    assert.equal(store.chatDraft(), null);
    assert.equal(await store.confirmChatDraft(), null, "no draft, no request");
    assert.equal(store.db().requests.filter((r) => !store.isHomeListRequest(r.id)).length, 0);
  });

  test("the confirm screen asks for agreement and shows the summary", () => {
    const page = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats", "new", "page.tsx"), "utf8");
    assert.match(page, /Is this what you&apos;re looking for\?/);
    /* PM 2026-12-27: renamed to "Yes, Agree" - the arrow and the word
       "map" were describing the next screen in the button's own label. */
    assert.match(page, /Yes, Agree/);
    assert.doesNotMatch(page, /Nobody is contacted until you agree/,
      "the caption below the buttons was removed in the same pass");
    assert.match(page, /No - let me rephrase|No -/);
    /* PM 2026-12-27: the "red pins" caption went with the rest of that
       line. What it explained - that nobody is contacted until you agree
       - is what the two buttons themselves now say. */
  });
});

describe("onboarding tags land on the user and steer who is asked", () => {
  test("interest hashtags answered in onboarding are assigned to the user", async () => {
    store.resetStore();
    const r = auth.createAccount({ email: `tags-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout", interest_places: "#foodie | #reading" } as never, "");
    assert.ok(store.currentUser().interests.includes("foodie"), "foodie tag assigned");
    assert.ok(store.currentUser().interests.includes("reading"), "reading tag assigned");
    assert.ok(!store.currentUser().interests.includes("#foodie"), "stored without the #");
  });

  test("a tagged question reaches only locals carrying the tag", async () => {
    await setup();
    const warm = (await store.createRequest({ questionText: "warm pool", kindOverride: "company", areaId: "area-hsr" })).request;
    store.matchHelpers(warm);
    const pool = store.db().users.filter((u) => u.accountFlags.includes("demo-local"));
    pool[0].interests = ["foodie"];
    pool[1].interests = ["cricket"];
    const { request } = await store.createRequest({
      questionText: "grocery buddy Saturday?",
      kindOverride: "company", areaId: "area-hsr",
      prefs: { gender: null, tags: ["foodie"], areaId: "area-hsr" },
    });
    const out = store.matchHelpers(request);
    const ids = out.notified.map((n) => n.person.id);
    assert.ok(ids.includes(pool[0].id), "the foodie local is notified");
    assert.ok(!ids.includes(pool[1].id), "the cricket-only local is not");
  });
});

describe("every local-directed question emails the notified locals once", () => {
  test("the map page triggers the emails; each local gets the summary + reply link, once", async () => {
    await setup();
    assert.match(PEOPLE_PAGE, /emailNotifiedLocals\(req\.id\)/);
    const { request } = await store.createRequest({
      questionText: "Are there good chicken dishes at D-Mart?",
      kindOverride: "ask_locals",
      areaId: "area-hsr",
      radiusKm: 10,
    });
    store.matchHelpers(request);
    emailNotifiedLocals(request.id);
    const mails = store.db().outbox.filter((m) => m.subject === "A newcomer near you asked something");
    const notified = store.notifiedFor(request.id);
    assert.equal(mails.length, notified.length, "one email per notified local");
    assert.ok(mails.every((m) => m.link === `/chats#q-${request.id}`), "reply link lands on the chat list");
    assert.ok(mails.every((m) => m.body.includes(request.summary ?? request.questionText)), "email leads with the AI summary");
    emailNotifiedLocals(request.id);
    assert.equal(store.db().outbox.filter((m) => m.subject === "A newcomer near you asked something").length, notified.length, "never re-sent");
  });

  test("the summary falls back to the question's first sentence without an API key", async () => {
    setSummaryFetcherForTests(null);
    delete process.env.MISTRAL_API_KEY;
    await setup();
    const { request } = await store.createRequest({
      questionText: "Is 4th Street safe at night? Any tips?",
      kindOverride: "ask_locals",
      areaId: "area-hsr",
    });
    assert.equal(request.summary, "Is 4th Street safe at night?");
  });
});

test("Enter sends the question to Ally (Shift+Enter is a new line)", () => {
  assert.match(FORM, /onKeyDown=\{\(e\) => \{/);
  assert.match(FORM, /if \(e\.key === "Enter" && !e\.shiftKey && canAsk\)/);
  assert.match(FORM, /e\.currentTarget\.form\?\.requestSubmit\(\)/);
});

/* PM 2026-12-17: Find Company is for occasional company only - dating is an
   absolute no: refused with the dating-platform message, counted as a strike,
   barred on repeats. Errand/study/gym questions pass through. */
describe("dating guard on the Find Company screen", () => {
  const ACTIONS_SRC = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
  const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/chats/new/page.tsx"), "utf8");

  test("a dating/matchmaking question is refused, struck, and barred on repeats", () => {
    assert.match(ACTIONS_SRC, /rules\.misuseCheck\(questionText\) === "dating"/);
    assert.match(ACTIONS_SRC, /additionVet\.reason === "matchmaking"/);
    assert.match(ACTIONS_SRC, /store\.recordMisuseStrike\("warning"\)/);
    assert.match(ACTIONS_SRC, /misuseStrikeCount\(\) >= 3/);
    assert.match(ACTIONS_SRC, /redirect\("\/chats\/new\?error=barred"\)/);
    assert.match(ACTIONS_SRC, /redirect\("\/chats\/new\?error=dating"\)/);
    assert.match(PAGE, /not a dating platform/);
    assert.match(PAGE, /use a\s+dating app/);
    assert.match(PAGE, /barred from posting/i);
  });

  test("errand / study / gym company questions are NOT dating", () => {
    assert.equal(rules.misuseCheck("I need a company to go to the gym with"), null);
    assert.equal(rules.misuseCheck("anyone up for grocery shopping this weekend?"), null);
    assert.equal(rules.misuseCheck("UPSC aspirants to brainstorm with"), null);
    assert.equal(rules.misuseCheck("looking for a date tonight"), "dating");
    assert.equal(rules.misuseCheck("find me a girlfriend"), "dating");
    const v = rules.vetAddition("find me a wife");
    assert.ok(v.ok === false && v.reason === "matchmaking");
  });
});

describe("questions that do not need company are sent back (PM 2026-12-17)", () => {
  test("'tell me about whether' and factual asks are flagged; company asks pass", () => {
    let v = rules.vetCompanyQuestion("tell me about whether");
    assert.ok(v.ok === false && /doesn't require company/.test(v.message) && /Please revise your question/.test(v.message));
    assert.ok(rules.vetCompanyQuestion("will it rain tomorrow?").ok === false);
    assert.ok(rules.vetCompanyQuestion("what is the capital of France?").ok === false);
    assert.ok(rules.vetCompanyQuestion("where to find the best samosa?").ok === false);
    assert.ok(rules.vetCompanyQuestion("what should I do in my free time?").ok === false);
    assert.ok(rules.vetCompanyQuestion("how do I do yoga?").ok === false);
    assert.ok(rules.vetCompanyQuestion("what netflix series to watch?").ok === false);
    assert.ok(rules.vetCompanyQuestion("any online course for python?").ok === false);
    /* ...unless a company keyword is in it */
    assert.ok(rules.vetCompanyQuestion("where to find someone for the best samosa run?").ok === true);
    assert.ok(rules.vetCompanyQuestion("I need a company to go to the gym with").ok === true);
    assert.ok(rules.vetCompanyQuestion("anyone up for grocery shopping this weekend?").ok === true);
    assert.ok(rules.vetCompanyQuestion("UPSC aspirants to brainstorm with").ok === true);
    /* no "company" keyword needed - "connect with someone" is company-shaped */
    assert.ok(rules.vetCompanyQuestion("Looking to connect with someone who has experience of going to the reiki center at Indiranagar").ok === true);
    assert.ok(rules.vetCompanyQuestion("looking to connect with a foodie").ok === true);
    /* a company keyword wins over a factual opener */
    assert.ok(rules.vetCompanyQuestion("what is the weather and anyone up for a walk?").ok === true);
  });

  test("the action redirects with error=notcompany and the page shows the revise message", () => {
    const A = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
    const P = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/chats/new/page.tsx"), "utf8");
    assert.match(A, /rules\.vetCompanyQuestion\(questionText\)/);
    assert.match(A, /redirect\(`\/chats\/new\?error=notcompany&q=\$\{encodeURIComponent\(questionText\.slice\(0, 400\)\)\}`\)/, "the refused question rides back in ?q=");
    assert.match(P, /error === "notcompany"/);
    assert.match(P, /initialQuestion=\{\(q \?\? ""\)\.slice\(0, 400\)\}/, "the refused question prefills the textbox");
    assert.match(P, /doesn&apos;t require company/);
    assert.match(P, /Please revise your question/);
  });
});

test("the refused question stays in the textbox (PM 2026-12-17)", () => {
  const form = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/chats/new/CreateChatForm.tsx"), "utf8");
  assert.match(form, /initialQuestion\?: string;/);
  assert.match(form, /useState\(initialQuestion\)/);
});

test("the gender selector has Anyone / Women / Men and no Other (PM 2026-12-17)", () => {
  const form = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/chats/new/CreateChatForm.tsx"), "utf8");
  const genders = form.match(/const GENDERS = \[[\s\S]*?\];/)[0];
  assert.match(genders, /"any", label: "Anyone"/);
  assert.match(genders, /"women"/);
  assert.match(genders, /"men"/);
  assert.ok(!/"other"/.test(genders), "no Other option - Anyone covers it");
});

describe("PM 2026-12-24: the Ask button is unmistakably enabled", () => {
  const CSS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "globals.css"), "utf8");
  test("enabled Ask is black (var(--accent)); only the disabled state is grey", () => {
    const block = CSS.slice(CSS.indexOf(".fc-ask {"), CSS.indexOf(".fc-ask:disabled") + 200);
    assert.match(block, /\.fc-ask \{[\s\S]*?background: var\(--accent\);/);
    assert.match(block, /\.fc-ask:disabled \{ background: var\(--fc-rest\);/);
  });

  test("the button gates on the typed/spoken question alone, nothing else", () => {
    assert.match(FORM, /const canAsk = question\.trim\(\)\.length > 0;/);
    assert.match(FORM, /<button type="submit" className="fc-ask" disabled=\{!canAsk\}>/);
    assert.match(FORM, /onChange=\{\(e\) => setQuestion\(e\.target\.value\)\}/);
    assert.match(FORM, /onTranscript=\{\(t\) => setQuestion/);
  });
});
