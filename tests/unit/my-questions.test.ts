/* Questions, not threads.
 *
 * PM 2026-12-07, verbatim: "previous questions posted to all locals in an
 * area or selected locals should be listed in the order of date at which
 * update was obtained for the question. Update date is updated once any
 * local or selected local responds ... when question is posted to all locals
 * in the area, the response can comprise of response from different locals
 * in the area. Different response must be clearly distinguished."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...p: string[]) => readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const STORE = F("lib", "store.ts");
const CHATS = F("app", "(app)", "chats", "page.tsx");
const LIST = F("app", "(app)", "chats", "QuestionsList.tsx");
const HOME = F("app", "(app)", "home", "page.tsx");
const ACTIONS = F("lib", "actions.ts");

describe("myQuestions", () => {
  test("updatedAt is DERIVED, never a stored column", () => {
    /* A stored column has to be written everywhere a reply can arrive and
       is wrong the first time one of those paths forgets. */
    /* Scoped to AllyRequest, which is what this rule is about. It used to
       scan the whole of types.ts, so it also forbade an updatedAt on any
       OTHER entity - and the summary cards legitimately have one (the
       "Updated: {date time}" pill is read from profiles.updated_at, a
       column written on every save, not derived from anything). */
    const types = F("lib", "types.ts");
    const req = types.slice(types.indexOf("export interface AllyRequest"));
    const reqBody = req.slice(0, req.indexOf("\n}"));
    assert.ok(!/updatedAt[?]?:\s*string/.test(reqBody),
      "AllyRequest must not grow an updatedAt field");
    assert.match(STORE, /const updatedAt = responses\.length/);
  });

  test("only a reply FROM SOMEONE ELSE counts as an update", () => {
    assert.match(STORE, /m\.senderId !== me/,
      "otherwise the asker's own follow-up bumps their own question");
  });

  test("a notified local who never replied is not shown as a response", () => {
    assert.match(STORE, /g\.messages\.length > 0/);
  });

  test("sorted by update date, falling back to the posted date", () => {
    assert.match(STORE, /\(b\.updatedAt \?\? b\.postedAt\)\.localeCompare\(a\.updatedAt \?\? a\.postedAt\)/);
  });

  test("blocked messages never surface as a reply", () => {
    assert.match(STORE, /m\.status !== "blocked" && m\.senderId !== me/);
  });
});

describe("the chat screen", () => {
  test("it is question-centric now, not thread-centric", () => {
    assert.match(CHATS, /myQuestions\(\)/);
    assert.ok(!/myThreads\(\)/.test(CHATS),
      "one question answered by three locals must be ONE card, not three rows");
  });

  test("both dates are shown and labelled", () => {
    assert.match(LIST, /Posted \{stamp\(q\.postedAt\)\}/);
    assert.match(LIST, /Updated \{stamp\(q\.updatedAt\)\}/);
    assert.match(LIST, /Not updated yet/);
  });

  test("who it went to is named either way", () => {
    assert.match(STORE, /locals of \$\{area\.name\}/);
    /* lower case on purpose: it reads "Posted to locals of Koramangala".
       The screen used to lowercase the whole string, which also
       lowercased the area name. */
    assert.match(STORE, /single\s*\?\s*single\.displayName/);
  });

  test("a chatbot question never shows 'Posted to locals ... Not updated yet'", () => {
    /* It was asked to the home chatbot, not posted to locals - the caption
       is "Answered by Ally" and the thread is the session's Q&A. */
    assert.match(LIST, /\{q\.isChatbot \? \(/);
    assert.match(LIST, /Answered by Ally in the home chat/);
    const capAt = LIST.indexOf("Posted to {q.postedTo}");
    assert.ok(capAt > LIST.indexOf("{q.isChatbot ? ("),
      "the 'Posted to ...' caption sits inside the non-chatbot branch only");
    assert.match(LIST, /q\.chatbotMessages\.map\(\(m\) => \(/, "the expanded thread renders the session's Q&A");
    assert.match(STORE, /isChatbot: r\.sessionId != null/);
    assert.match(STORE, /chatbotMessages: cbSession/);
  });

  test("a like / dislike given in the home chat is shown on the Ally answer in My Queries", () => {
    /* the vote rides on the message data from the store */
    assert.match(STORE, /vote: chatbotVoteOf\(m\.id\)/);
    /* and the thread renders it next to the Ally answer, display only */
    assert.match(LIST, /m\.role === "ally" && m\.vote && \(/);
    assert.match(LIST, /aria-label=\{m\.vote === "like" \? "Liked in the home chat" : "Disliked in the home chat"\}/);
    assert.match(LIST, /color: m\.vote === "like" \? "var\(--lantern-ink\)" : "var\(--danger\)"/);
  });

  test("a local's reply keeps its interactive vote with its state in My Queries", () => {
    assert.match(LIST, /<ResponseVote messageId=\{m\.id\} threadId=\{g\.threadId\} initial=\{m\.vote \?\? null\} \/>/);
    assert.match(STORE, /messages: msgs\.map\(\(m\) => \(\{ \.\.\.m, vote: responseVoteOf\(m\.id\) \}\)\)/);
  });

  test("each local's replies are visibly separated", () => {
    assert.match(LIST, /borderLeft: "3px solid var\(--accent-mid\)"/);
    assert.match(LIST, /g\.person!\.displayName/);
  });
});

describe("getting there", () => {
  test("Ask always lands on the chat list with the Company CTA (PM 2026-12-18: /ask/[id] is never called)", () => {
    assert.match(ACTIONS, /redirect\("\/chats"\);/);
    assert.ok(!/toLocals \?/.test(ACTIONS), "no branch sends anyone to /ask/[id] or the map after Ask");
  });

  test("Home carries NO chat history list - the full list lives in the Chats tab (PM)", () => {
    const bare = HOME.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.ok(!/History/.test(bare), "no History section on Home");
    assert.ok(!/history\.map/.test(bare), "no history rows rendered");
    assert.ok(!/\/chats#q-\$\{r\.id\}/.test(bare), "no per-question history links");
    /* the single last-question card stays, linking into /chats */
    /* Renamed "Last question" on 2026-12-21, with the PM screenshot. */
    assert.match(bare, /Last question/);
    assert.match(bare, /destinationFor\(latest, chatByRequest\)/);
  });

  test("one formatter, so Home and the chat screen cannot disagree", () => {
    for (const f of [HOME, LIST]) assert.match(f, /from "@\/lib\/when"/);
    assert.ok(!/function relative\(iso: string\)/.test(HOME), "the local copy is gone");
  });
});

/* Home's cached lists are not questions, and are not everybody's.
 *
 * PM 2026-12-07: "troubleshoot why curation for bangalore is getting
 * displayed and FIX IT" - a user in Visakhapatnam, area Akkayyapalem, was
 * shown Central Silk Board, Bommanahalli Metro Station and Silk Board Bus
 * Stand. All three are in Bengaluru.
 */
describe("the Home list cache", () => {
  const STORE2 = F("lib", "store.ts");

  test("THE BUG: the cache key was a constant, in a store shared by everyone", () => {
    /* db() is one in-memory store per process. Keyed on "r-foryou" alone,
       the first person to load Home filled it and everyone after them read
       their picks - which is why the AREAS were right (live list) and only
       the PLACES were someone else's. */
    assert.match(STORE2, /function homeListId\(/);
    /* Built from searchScopeKey since 2026-12-20, which carries the person,
       the area AND the landmark - two landmarks in one area now search from
       different origins, so they are different curations. */
    /* PM 2026-12-27: the area is still in the key, but by NAME. An area's
       ID depends on which source answered that fetch and the mirrors fail
       routinely, so one lambda resolved "Bakrol" and the next did not -
       and the key moved under her, serving a DIFFERENT cached curation on
       the way back from the Bookmarks tab. The intent pinned here is
       unchanged: the person AND the area are both in the key. */
    assert.match(STORE2, /\$\{actingUserId\(\)\}:\$\{areaKey\}/,
      "the person AND the area must be in the key");
    assert.match(STORE2, /searchAreaName/,
      "the area is keyed by the name the person chose, which does not move");
    assert.match(STORE2, /return `\$\{kind\}:\$\{searchScopeKey\(\)\}`;/);
    assert.ok(!/id: "r-foryou", userId/.test(STORE2), "the constant id is gone");
    assert.ok(!/id: "r-essentials", userId/.test(STORE2));
  });

  test("the list follows the area, because the area is in the key", () => {
    /* The same constant also meant changing the neighbourhood re-read a
       cache keyed on nothing, so the picks never moved. */
    /* PM 2026-12-27: the area part is the NAME now (see above), so the
       key still moves with the neighbourhood - it just stops moving when
       only the FETCH changed. */
    assert.match(STORE2, /\$\{areaKey\}\$\{where\}`;/);
  });

  test("one definition of 'this is Home's own list', used everywhere", () => {
    assert.match(STORE2, /export function isHomeListRequest/);
    /* The prefix form must still match, or refreshForYou stops clearing. */
    assert.match(STORE2, /id === k \|\| id\.startsWith\(`\$\{k\}:`\)/);
    for (const f of [HOME, STORE2]) assert.match(f, /isHomeListRequest\(/);
  });

  test("they never surface in /chats as questions the person asked", () => {
    assert.match(STORE2, /r\.userId === me && !isHomeListRequest\(r\.id\)/);
  });

  test("refreshForYou still clears them", () => {
    assert.match(STORE2, /db\(\)\.requests\.filter\(\(r\) => !isHomeListRequest\(r\.id\)\)/);
  });
});

/* One process, one registry: a city picked by one person is not everyone's.
 *
 * PM 2026-12-07: "Why is area not populated in the dropdown?" - the dropdown
 * showed Barapeta, in Assam, to someone nowhere near it.
 */
describe("the area registry is not borrowed - it is not touched at all", () => {
  const AREAS = F("lib", "areas.ts");
  const ROUTE = F("app", "api", "areas", "route.ts");

  /* SUPERSEDED 2026-12-14, and by something stronger. This block used to
     pin the borrow-and-restore-in-a-finally fix for the Barapeta defect
     (PM 2026-12-07). Borrowing was still mutation of process-wide state,
     and the restore fired while OTHER requests were mid-await - so it
     became a cause of the same class of defect it was meant to stop:
     "AREAS OF BANGALORE ARE DISPLAYED FOR URI" (PM 2026-12-14). What is
     pinned now is that the route shares nothing, which makes both
     defects impossible rather than one of them narrower. */

  test("THE BUG: /api/areas switched the whole process from a query param", () => {
    const bare = ROUTE.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/setActiveCity/.test(bare),
      "the route must not set the process-wide city, not even to put it back");
    assert.ok(!/areasSnapshot\(\)/.test(bare),
      "nor read the process-wide list, which another request can move mid-await");
    assert.ok(!/areasSnapshot\(\s*\)/.test(bare) && (!/areasSnapshot/.test(bare) || /areasSnapshot\(id\)/.test(bare)),
      "the only areasSnapshot call allowed is the deadline fallback reading the ASKED city's cache by id (PM 2026-12-24)");
  });

  test("the city travels as an argument, so a concurrent request cannot change it", () => {
    assert.match(ROUTE, /getAreas\(cityId\)/);
    assert.match(AREAS, /export async function getAreas\(forCity\?: string\)/);
    /* Captured once at entry, never re-read after an await. */
    assert.match(AREAS, /const cityId = forCity \?\? activeCityId;/);
  });

  test("the current city is still readable, for callers that legitimately have one", () => {
    assert.match(AREAS, /export function activeCity\(\): string/);
  });
});

describe("Home does not offer the same thing three times", () => {
  test("the bottom Ask-locals stands down when the sections already ask", () => {
    /* PM 2026-12-07: "Ask locals at the bottom should not be shown because
       we are already showing 2 ask locals, 1 per section above." An empty
       rail's own empty state carries "Ask locals instead". */
    /* THREE rails since 2026-12-14 (Essentials, "You might like to
       explore these", Events), so the stand-down reads all three. */
    /* PM 2026-12-16: ask locals is removed from the curation page entirely. */
    assert.ok(!/<AskLocalsCta/.test(HOME), "no ask-locals CTA remains on Home");
  });

  test("but it survives when there are picks, or Home cannot ask at all", () => {
    assert.ok(!/Ask locals instead/.test(HOME.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")), "no empty-state ask-locals offers remain");
  });
});

describe("duplicate asks (PM 2026-12-16: 'why did 8 duplicate questions get posted?')", () => {
  test("the same question, same area, within two minutes returns the SAME request", async () => {
    const { createRequest, resetStore, setActingUser, db, applyOnboardingAnswers, establishCity } =
      await import("../../src/frontend/lib/store.ts");
    const areasMod = await import("../../src/frontend/lib/areas.ts");
    const { areas: fixtureAreas } = await import("../../src/frontend/lib/seed.ts");
    const { setPlacesClientForTests, seedBackedPlacesStubForTests, setGeocodingClientForTests, seedBackedGeocodingStubForTests, setEventsClientForTests, seedBackedEventsStubForTests } =
      await import("../../src/frontend/lib/integrations/index.ts");
    setPlacesClientForTests(seedBackedPlacesStubForTests);
    setGeocodingClientForTests(seedBackedGeocodingStubForTests);
    setEventsClientForTests(seedBackedEventsStubForTests);
    areasMod.setAreaFetcherForTests(async () => []);
    areasMod.setContinuityForTests(fixtureAreas);
    areasMod.setActiveCity("city-blr");
    resetStore();
    const auth = await import("../../src/frontend/lib/auth.ts");
    const r = auth.createAccount({ email: "dupe@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    setActingUser(r.account.userId);
    await establishCity("Bengaluru");
    await areasMod.getAreas();
    applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
    const a = await createRequest({ questionText: "is 4th Street safe at night?", arriveAtMinutes: 660 });
    const b = await createRequest({ questionText: "is 4th Street safe at night?", arriveAtMinutes: 660 });
    assert.equal(a.request.id, b.request.id, "a re-submitted identical ask is the same request");
    const c = await createRequest({ questionText: "where can I buy paint?", arriveAtMinutes: 660 });
    assert.notEqual(c.request.id, a.request.id, "a different question is a new request");
  });
});

describe("no seeded or hard-coded chats (PM 2026-12-16)", () => {
  test("the store boots with zero threads, messages, requests and notifications", async () => {
    const store = await import("../../src/frontend/lib/store.ts");
    store.resetStore();
    const d = (store as unknown as { db(): Record<string, unknown[]> }).db();
    for (const k of ["threads", "messages", "requests", "notifications", "threadParticipants"]) {
      assert.deepEqual(d[k] ?? [], [], `${k} must boot empty`);
    }
  });

  test("seed.ts exports no chat/request collections", async () => {
    const seed = await import("../../src/frontend/lib/seed.ts");
    for (const k of ["threads", "messages", "requests", "notifications", "threadParticipants", "threadOutcomes"]) {
      assert.ok(!(k in seed), `seed.${k} must not exist`);
    }
  });
});
