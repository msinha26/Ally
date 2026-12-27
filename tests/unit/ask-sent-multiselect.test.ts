/* PM 2026-12-24, two requests:
   1. The ask form's "Where should Ally look?" must POPULATE (it showed
      "No areas loaded yet" on a cold lambda: users.city_id was written at
      onboarding but never read back, so the rebuilt user had no city and
      the areas registry had no active city) and allow selecting MORE THAN
      ONE area, MAX 5.
   2. After a housing/local ask is submitted, the user lands on a
      confirmation screen - animated tick, "locals have been notified",
      link to My Queries - where the question shows one pin per selected
      area, its posted date-time, and the reply thread with like/dislike. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FE, p), "utf8");

const ASK = read("app/(app)/ask/page.tsx");
const MULTI = read("components/AreaMultiSelect.tsx");
const ACTIONS = read("lib/actions.ts");
const STORE = read("lib/store.ts");
const TYPES = read("lib/types.ts");
const PERSIST = read("lib/persist.ts");
const SESSION = read("lib/session.ts");
const QL = read("app/(app)/chats/QuestionsList.tsx");
const CSS = read("app/globals.css");
const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");

describe("the area dropdown is populated and multi-select, max 5", () => {
  test("AreaMultiSelect is a multiple select named areaId, capped at MAX_AREAS=5", () => {
    assert.match(MULTI, /export const MAX_AREAS = 5;/);
    assert.match(MULTI, /<select[\s\S]*?name="areaId"[\s\S]*?multiple/);
    assert.match(MULTI, /next\.slice\(0, MAX_AREAS\)/);
    assert.match(MULTI, /No areas loaded yet/);
  });

  test("the ask page uses AreaMultiSelect with the city's area snapshot", () => {
    assert.match(ASK, /<AreaMultiSelect/);
    assert.match(ASK, /options=\{areas\.areasSnapshot\(\)\.map/);
    assert.doesNotMatch(ASK, /<select[\s\S]*?name="areaId"[\s\S]*?areasSnapshot\(\)\.map/);
  });

  test("askAction reads ALL areaId values and caps at 5 server-side", () => {
    assert.match(ACTIONS, /formData\.getAll\("areaId"\)[\s\S]*?\.slice\(0, 5\)/);
    assert.match(ACTIONS, /areaIds,\s*\n\s*radiusKm,/);
  });

  test("createRequest validates every area id, caps at 5, keeps the first as primary", () => {
    assert.match(STORE, /const areaIds = \(input\.areaIds \?\? \[\]\)\.map\(\(x\) => known\(x\)\)/);
    assert.match(STORE, /\.slice\(0, 5\)/);
    assert.match(STORE, /areaIds: areaIds\.length > 1 \? areaIds : undefined,/);
    assert.match(TYPES, /areaIds\?: string\[\];/);
  });
});

describe("the empty dropdown on a cold lambda is fixed at the root", () => {
  test("users.city_id is read back and the city re-registered from the cities table", () => {
    assert.match(PERSIST, /export async function fetchUserCityId\(userId: string\)/);
    assert.match(PERSIST, /select=city_id&id=eq\./);
    assert.match(PERSIST, /export async function persistCity\(/);
    assert.match(PERSIST, /export async function fetchCityById\(id: string\)/);
    const hyd = STORE.slice(STORE.indexOf("export async function hydrateUserContent"));
    assert.match(hyd, /persist\.fetchUserCityId\(userId\)/);
    assert.match(hyd, /cities\.registerLiveCity\(\{ name: row\.name, state: row\.state, lat: row\.lat, lng: row\.lng \}\)/);
    assert.match(hyd, /areas\.setActiveCity\(u\.cityId\)/);
  });

  test("the chosen live city is mirrored to the cities table", () => {
    assert.match(STORE, /persist\.mirror\(\(\) => persist\.persistCity\(\{/);
  });

  test("requireUser re-points the acting user after hydration so the city is active", () => {
    const gate = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.ok(
      gate.indexOf("await store.hydrateUserContent(account.userId);")
      < gate.indexOf("store.setActingUser(account.userId);", gate.indexOf("hydrateUserContent")),
      "setActingUser runs again AFTER hydration",
    );
  });

  test("schema declares cities and requests.area_ids", () => {
    assert.match(SCHEMA, /create table if not exists cities \(/);
    assert.match(SCHEMA, /alter table requests add column if not exists area_ids text;/);
    assert.match(SCHEMA, /alter table cities enable row level security;/);
  });
});

describe("the confirmation screen after a local ask", () => {
  test("/ask/sent exists with the tick, the message and the My Queries link", () => {
    const sentPath = join(FE, "app", "(app)", "ask", "sent", "page.tsx");
    assert.ok(existsSync(sentPath), "ask/sent/page.tsx exists");
    const sent = read("app/(app)/ask/sent/page.tsx");
    assert.match(sent, /className="ally-tick"/);
    assert.match(sent, /Locals have been notified/);
    assert.match(sent, /\/chats#q-\$\{req\.id\}|\/chats/);
    assert.match(sent, /Go to Queries/);
    /* one pin per selected area */
    assert.match(sent, /areaNames\.map/);
  });

  test("the tick animation is pure CSS in the app's own colors", () => {
    assert.match(CSS, /@keyframes ally-tick-circle/);
    assert.match(CSS, /@keyframes ally-tick-check/);
    assert.match(CSS, /\.ally-tick \.ring \{[\s\S]*?animation: ally-tick-circle/);
    assert.match(CSS, /\.ally-tick \.check \{[\s\S]*?animation: ally-tick-check/);
  });

  test("askAction sends every asked question to My Queries /chats (PM 2026-12-25)", () => {
    const fn = ACTIONS.slice(ACTIONS.indexOf("export async function askAction"));
    const body = fn.slice(0, fn.indexOf("export async function", 10));
    assert.match(body, /redirect\("\/chats"\)/);
    assert.ok(!/redirect\(`\/ask\/sent/.test(body), "no redirect to the old confirmation screen");
  });
});

describe("My Queries shows one pin per selected area", () => {
  test("myQuestions carries areaNames for every selected area", () => {
    const mq = STORE.slice(STORE.indexOf("const postedTo = single"));
    assert.match(mq, /r\.areaIds && r\.areaIds\.length > 0 \? r\.areaIds : r\.areaId \? \[r\.areaId\] : \[\]/);
    assert.match(mq, /areaNames,/);
  });

  test("the question card renders a pin pill per area name", () => {
    assert.match(QL, /!q\.isChatbot && \(q\.areaNames\.length > 0 \|\| q\.prefLabels\.length > 0\)/);
    assert.match(QL, /q\.areaNames\.map\(\(n\) =>/);
  });

  test("posted date-time and the like/dislike reply thread were already there", () => {
    assert.match(QL, /Posted \{stamp\(q\.postedAt\)\}/);
    assert.match(QL, /<ResponseVote messageId=\{m\.id\} threadId=\{g\.threadId\} initial=\{m\.vote \?\? null\} \/>/);
  });
});

describe("PM 2026-12-24: Find Company's Proceed uses the same confirmation screen", () => {
  test("confirmChatAction redirects to My Queries /chats, not the people map (PM 2026-12-25)", () => {
    const ACTIONS = read("lib/actions.ts");
    const body = ACTIONS.slice(ACTIONS.indexOf("export async function confirmChatAction"));
    assert.match(body, /redirect\("\/chats"\)/);
    assert.ok(!/redirect\(`\/ask\/sent/.test(body), "no redirect to the old confirmation screen");
    assert.doesNotMatch(body.slice(0, body.indexOf("}")), /requests\/\$\{request!\.id\}\/people/);
  });

  test("My Queries shows preference pins (gender label, #tags) next to the area pins", () => {
    const STORE = read("lib/store.ts");
    const mq = STORE.slice(STORE.indexOf("const prefLabels"));
    assert.match(mq, /r\.prefs\.gender === "women" \? "Women" : r\.prefs\.gender === "men" \? "Men"/);
    assert.match(mq, /prefLabels\.push\(`#\$\{t\}`\)/);
    const QL = read("app/(app)/chats/QuestionsList.tsx");
    assert.match(QL, /q\.prefLabels\.map\(\(n\) =>/);
    assert.match(QL, /q\.areaNames\.length > 0 \|\| q\.prefLabels\.length > 0/);
  });
});
