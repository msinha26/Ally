/* PM 2026-12-25, constitutional audit: switching tabs (any order) must never
   make a page's data vanish. On Netlify a tab switch can land on a COLD
   lambda whose in-memory store is empty, so every tab's data must be
   persisted AND hydrated back. Pinned here:
     - requests/threads/messages are persisted with app_key + pin fields,
     - hydrateUserContent reads them back strictly (skipping home-list ids),
     - Ask / "Yes, I agree" land on My Queries (/chats), which renders the
       question with area + preference pins.
   Run: node --test tests/unit/cross-tab-hydration.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const SCHEMA = read("supabase/schema.sql");
const PERSIST = read("src/frontend/lib/persist.ts");
const STORE = read("src/frontend/lib/store.ts");
const ACTIONS = read("src/frontend/lib/actions.ts");
const QL = read("src/frontend/app/(app)/chats/QuestionsList.tsx");

describe("schema carries app_key + the pin fields (user must run the ALTERs; reads degrade safely)", () => {
  test("requests app_key + prefs/audience/budget/radius/summary/session pins", () => {
    for (const col of ["app_key text", "prefs jsonb", "audience text", "budget_minor integer",
      "radius_km numeric", "summary text", "session_id text"]) {
      assert.ok(SCHEMA.includes(`requests add column if not exists ${col}`), `requests ${col}`);
    }
  });
  test("users/threads/messages carry app_key for the uuid->demo-id mapping", () => {
    assert.ok(SCHEMA.includes("users add column if not exists app_key text"));
    assert.ok(SCHEMA.includes("threads add column if not exists app_key text"));
    assert.ok(SCHEMA.includes("threads add column if not exists request_app_key text"));
    assert.ok(SCHEMA.includes("messages add column if not exists app_key text"));
    assert.ok(SCHEMA.includes("messages add column if not exists thread_app_key text"));
  });
});

describe("write side persists the pin fields", () => {
  test("requestRow writes app_key + prefs + the rest", () => {
    const fn = PERSIST.slice(PERSIST.indexOf("export function requestRow"));
    assert.match(fn, /app_key: req\.id/);
    assert.match(fn, /prefs: req\.prefs \? JSON\.stringify\(req\.prefs\) : null/);
    assert.match(fn, /budget_minor: req\.budgetMinor/);
    assert.match(fn, /session_id: req\.sessionId/);
  });
  test("persistUser / persistThread / persistMessage(Strict) write app_key", () => {
    assert.match(PERSIST, /app_key: user\.id/);
    assert.match(PERSIST, /app_key: thread\.id/);
    assert.match(PERSIST, /app_key: msg\.id/);
  });
});

describe("strict readers exist for the ledger", () => {
  test("fetchRequestsForUserStrict / fetchThreadsForRequestsStrict / fetchMessagesForThreadsStrict", () => {
    assert.match(PERSIST, /export async function fetchRequestsForUserStrict\(/);
    assert.match(PERSIST, /export async function fetchThreadsForRequestsStrict\(/);
    assert.match(PERSIST, /export async function fetchMessagesForThreadsStrict\(/);
    const req = PERSIST.slice(PERSIST.indexOf("export async function fetchRequestsForUserStrict"));
    assert.match(req, /sbSelectStrict\(\s*"requests"/);
    assert.match(req, /order=created_at\.desc/);
  });
});

describe("hydrateUserContent restores the ledger on a cold lambda", () => {
  const hyd = STORE.slice(STORE.indexOf("export async function hydrateUserContent"));
  test("requests are read strictly with retries", () => {
    assert.match(hyd, /persist\.fetchRequestsForUserStrict\(userId\)/);
  });
  test("home-list requests ARE hydrated now - WITH their persisted picks (PM 2026-12-26)", () => {
    assert.ok(!/if \(isHomeListRequest\(r\.id\)\) continue;/.test(hyd), "no skip anymore - see the 12-26 describe below");
  });
  test("in-process rows win", () => {
    assert.match(hyd, /if \(d\.requests\.some\(\(x\) => x\.id === r\.id\)\) continue;/);
  });
  test("threads and messages follow their requests", () => {
    assert.match(hyd, /persist\.fetchThreadsForRequestsStrict\(appKeys\)/);
    assert.match(hyd, /persist\.fetchMessagesForThreadsStrict\(dbThreads\.map\(\(t\) => t\.id\)\)/);
    assert.match(hyd, /d\.threads\.push\(/);
    assert.match(hyd, /d\.messages\.push\(/);
  });
  test("hydrated requests carry prefs so the pins render", () => {
    assert.match(hyd, /prefs: r\.prefs/);
  });
});

describe("Ask lands on My Queries with the question + pins", () => {
  test("askAction redirects to /chats (not /ask/sent)", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const end = fn.indexOf("export async function", 10);
    const body = fn.slice(0, end);
    assert.match(body, /redirect\("\/chats"\)/);
    assert.ok(!/redirect\(`\/ask\/sent/.test(body), "askAction no longer redirects to the confirmation screen");
  });
  test("confirmChatAction: 'Yes, I agree' lands on /chats", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function confirmChatAction"));
    assert.match(fn, /redirect\("\/chats"\)/);
    assert.ok(!/redirect\(`\/ask\/sent/.test(fn), "confirmChatAction no longer redirects to /ask/sent");
  });
  test("My Queries renders the question with area pins and preference pins below it", () => {
    assert.match(QL, /q\.areaNames\.map/);
    assert.match(QL, /q\.prefLabels\.map/);
    assert.match(QL, /aria-label="Areas and preferences this was posted with"/);
  });
});

describe("PM 2026-12-26: the curation a person already saw is served again on a cold lambda", () => {
  const SCHEMA2 = read("supabase/schema.sql");
  const PERSIST2 = read("src/frontend/lib/persist.ts");
  const STORE2 = read("src/frontend/lib/store.ts");
  test("picks carry app_key + place_id (schema + all write paths)", () => {
    assert.ok(SCHEMA2.includes("picks add column if not exists app_key text"));
    assert.ok(SCHEMA2.includes("picks add column if not exists place_id text"));
    assert.ok((PERSIST2.match(/app_key: (?:p\.id|pick\.id|pickId)/g) ?? []).length >= 4, "persistCuration + feedback/saved + ensure all write app_key");
  });
  test("fetchPicksForRequestsStrict reads picks by request app keys", () => {
    assert.match(PERSIST2, /export async function fetchPicksForRequestsStrict\(/);
    assert.match(PERSIST2, /select=app_key,request_id,rank,name,reason,place_id/);
  });
  test("hydration no longer skips home-list requests and attaches their persisted picks", () => {
    const hyd = STORE2.slice(STORE2.indexOf("export async function hydrateUserContent"));
    assert.ok(!/if \(isHomeListRequest\(r\.id\)\) continue;/.test(hyd), "home-list ids hydrate too");
    assert.match(hyd, /persist\.fetchPicksForRequestsStrict\(appKeys\)/);
    assert.match(hyd, /r\.picks = picksByRequest\.get\(r\.id\) \?\? \[\]/);
    assert.match(hyd, /saved: d\.savedPickIds\.includes\(p\.id\)/);
  });
});

describe("PM 2026-12-26: 'Ask locals instead' on a pick detail always lands on My Queries", () => {
  test("askAction maps mode=ask_locals to kindOverride ask_locals", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.match(body, /modeRaw === "ask_locals" \? "ask_locals"/);
  });
  test("PM 2026-12-27: the AI gate reads EVERY ask - housing/ask-locals skip only the 'public' refusal, never garbage/inappropriate", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.ok(!/if \(!kindOverride\) \{[\s\S]*?vetLocalNeedWithAI/.test(body), "the vet no longer runs only for un-overridden asks");
    assert.match(body, /const localVet = await localNeedVet\.vetLocalNeedWithAI\(questionText\);/);
    assert.match(body, /const refuse = !kindOverride \|\| localVet\.reason !== "public";/,
      "a housing/ask-locals ask is refused for garbage/inappropriate/dating but NOT for 'public'");
    /* the refusal sends the person back to the SAME form, text kept */
    assert.match(body, /&mode=\$\{encodeURIComponent\(modeRaw\)\}/);
    assert.match(body, /&area=\$\{encodeURIComponent\(areaId\)\}/);
    assert.match(body, /&place=\$\{encodeURIComponent\(place\)\}/);
    assert.match(body, /&q=\$\{encodeURIComponent\(questionText\.slice\(0, 400\)\)\}/);
  });
  test("PM 2026-12-27: the garbage verdict's message reaches the /ask banner via ?why=", () => {
    const PAGE = read("src/frontend/app/(app)/ask/page.tsx");
    assert.match(PAGE, /\{error && \([\s\S]*?decodeURIComponent\(why\)/, "any error incl. garbage shows Ally's message");
    const VET = read("src/frontend/lib/localNeedVet.ts");
    assert.match(VET, /Sorry, I could not understand what you typed\. Please re-type your question again\./);
  });
  test("ask_locals requests are needsLocalJudgement and redirect to /chats with posted date-time", () => {
    assert.match(STORE, /label: "ask_locals", needsLocalJudgement: true/);
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.match(body, /redirect\("\/chats"\)/);
    assert.match(body, /persist\.persistRequestStrict\(request\)/);
    /* My Queries card shows the posted date-time */
    assert.match(QL, /Posted \{stamp\(q\.postedAt\)\}/);
  });
});

describe("PM 2026-12-26: ask screen has ← Back (history) and no duplicated About-place message", () => {
  const ASKPAGE = read("src/frontend/app/(app)/ask/page.tsx");
  test("← Home replaced by the BackLink (router.back with /home fallback)", () => {
    assert.ok(!ASKPAGE.includes("← Home"), "no ← Home on the ask screen");
    assert.match(ASKPAGE, /<BackLink \/>/);
    const BL = read("src/frontend/components/BackLink.tsx");
    assert.match(BL, /router\.back\(\)/);
    assert.match(BL, /← Back/);
  });
  test("the 'About {place} ... people in this area' line is gone; only the 10 km note remains", () => {
    assert.ok(!/people in this area will see your question/.test(ASKPAGE));
    assert.ok(!/About <strong>\{place\}<\/strong> in/.test(ASKPAGE));
    assert.match(ASKPAGE, /Locals within 10 km are notified\./);
    /* and it is the only muted line in the place branch */
    const branch = ASKPAGE.slice(ASKPAGE.indexOf('{place ? ('), ASKPAGE.indexOf(') : area ? ('));
    assert.equal((branch.match(/className="muted"/g) ?? []).length, 1, "exactly one message below the textbox");
  });
});

describe("PM 2026-12-26: button colour pairs (Settings KYC + pick detail)", () => {
  test("pick detail: Open in maps is black (btn), Ask locals instead is white (btn2)", () => {
    const pa = read("src/frontend/app/(app)/picks/[placeId]/PickActions.tsx");
    const mapsBtn = pa.slice(pa.indexOf('href={mapsUrl}'), pa.indexOf("</a>"));
    assert.match(mapsBtn, /className="btn"/);
    const askBtn = pa.slice(pa.indexOf("mode=ask_locals"), pa.indexOf("</Link>"));
    assert.match(askBtn, /className="btn2"/);
  });
  test("settings KYC: Start KYC black (st-btn-dark), Why KYC white (st-btn)", () => {
    const sp = read("src/frontend/app/(app)/settings/page.tsx");
    assert.match(sp, /className="st-btn st-btn-dark"[^>]*>\s*\{m\.verification\.state === "verified" \? "View KYC" : "Start KYC"\}/);
    const popup = read("src/frontend/components/WhyKycPopup.tsx");
    assert.match(popup, /className="st-btn"/);
  });
});

describe("PM 2026-12-26: place-ask AI gate is wired into askAction", () => {
  /* PM 2026-12-27: the system-privacy guard now runs between `if (place)`
     and the relevance vet - a message asking how Ally works is refused
     before any model call. The vet must still run inside the branch, which
     is what this pins; it no longer requires the two to be adjacent. */
  test("the ask form posts the place; askAction vets safety+relevance when present", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.match(body, /formData\.get\("place"\)/);
    assert.match(body, /if \(place\) \{[\s\S]{0,600}?const placeVet = await placeAskVet\.vetPlaceAskWithAI\(place, areaId \?\? "", questionText\)/);
    assert.match(body, /&error=\$\{placeVet\.reason\}&why=/);
    assert.match(body, /&place=\$\{encodeURIComponent\(place\)\}/);
    const askPage = read("src/frontend/app/(app)/ask/page.tsx");
    assert.match(askPage, /name="place" value=\{place\}/);
  });
  test("the offline safety net still runs first for every ask", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.ok(body.indexOf("rules.vetAddition(questionText)") < body.indexOf("vetPlaceAskWithAI"),
      "offline guardrail before the AI relevance vet");
  });
});

/* PM 2026-12-27: after Ask, the question must be on the Queries screen the
   moment the redirect lands - no waiting, no vanish. askAction creates the
   request in memory, strict-persists it, then redirects to /chats, whose
   myQuestions() reads the same in-memory store synchronously. */
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import * as integ from "../../src/frontend/lib/integrations/index.ts";
import { beforeEach } from "node:test";

integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

describe("PM 2026-12-27: a housing ask is on Queries immediately after Ask", () => {
  beforeEach(async () => {
    store.resetStore();
    const r = auth.createAccount({ email: `ask-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
  });

  test("createRequest (what askAction calls) is synchronously visible in myQuestions", async () => {
    const { request } = await store.createRequest({
      questionText: "Is the 4th cross road safe at night?",
      kindOverride: "housing",
      areaId: "hsr-layout",
      areaOnly: true,
    });
    const list = store.myQuestions();
    assert.ok(list.some((q) => q.request.id === request.id && q.request.questionText.includes("4th cross")),
      "the asked question is in the Queries list with no await/hydration in between");
  });
});

describe("PM 2026-12-27: returning to Home shows the loader, and 0 m lists are rebuilt", () => {
  test("home/loading.tsx never renders null - standard AllyLoader without the onboarding cookie", () => {
    const L = read("src/frontend/app/(app)/home/loading.tsx");
    assert.ok(!/return null;/.test(L), "no blank loading screen on tab switches");
    assert.match(L, /return <AllyLoader minHeight="60vh" \/>;/);
    assert.match(L, /ally-just-onboarded/); // post-onboarding special message still gated
    assert.match(L, /Give us a moment\. Ally is finding picks for you\./);
  });
  test("homeRail does not serve a cached list whose picks all read 0 m (legacy distance_m rows)", () => {
    const fn = STORE.slice(STORE.indexOf("async function homeRail"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /cached\.picks\.some\(\(p\) => p\.distanceM > 0\)/,
      "a cached list is only trusted when at least one pick has a real distance");
  });
});
