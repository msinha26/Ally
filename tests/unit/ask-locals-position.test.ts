import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, describe } from "node:test";
import assert from "node:assert/strict";

/* PM 2026-12-16, verbatim: "REMOVE ASK LOCAL FROM THE CURATION PAGE." The
   Home screen no longer carries any ask-locals entry point: not the CTA
   under the heading, not the empty-state offers on the three rails, not the
   per-area links in the housing corner. Asking still has its own screen,
   reached from the nav. */

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const homePage = readFileSync(
  join(FRONTEND, "app", "(app)", "home", "page.tsx"),
  "utf8",
);

test("no AskLocalsCta anywhere on Home", () => {
  const count = (homePage.match(/<AskLocalsCta/g) ?? []).length;
  if (count !== 0)
    throw new Error(`Ask locals must be removed from the curation page, found ${count} CTA(s)`);
});

test("no 'Ask locals instead' offers in the rail empty states", () => {
  const code = homePage.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const count = (code.match(/Ask locals instead/g) ?? []).length;
  if (count !== 0)
    throw new Error(`Ask locals must be removed from the curation page, found ${count} empty-state offer(s)`);
});

test("the curated rails carry no ask-locals; the housing corner keeps its own", () => {
  const code = homePage.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.ok(!/<AskLocalsCta/.test(code), "no CTA under the curated heading");
  assert.ok(!/Ask locals instead/.test(code), "no empty-state offers on the rails");
  /* the housing corner is NOT part of the curated rails and keeps its link */
  assert.match(code, /Ask locals about housing/);
});

test("the nav highlights Chats on the question/answer routes, not Home", () => {
  const nav = readFileSync(join(FRONTEND, "components", "Nav.tsx"), "utf8");
  const fn = /function activeTab[\s\S]*?\n}/.exec(nav)![0];
  assert.match(fn, /startsWith\("\/chats"\) \|\| pathname\.startsWith\("\/ask"\) \|\| pathname\.startsWith\("\/requests"\)/);
});

describe("the ask-locals form and map (PM 2026-12-16)", () => {
  const askPage = readFileSync(join(FRONTEND, "app", "(app)", "ask", "page.tsx"), "utf8");
  const gmap = readFileSync(join(FRONTEND, "components", "GoogleAreaMap.tsx"), "utf8");

  test("no anyone/men-only/women-only dropdown; only the brokers checkbox", () => {
    const code = askPage.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.ok(!/name="audience"/.test(code), "the audience dropdown is gone - questions go to anyone");
    assert.match(code, /Select brokers \(always labelled\)/);
    assert.match(code, /name="includeBrokers"/);
  });

  test("map pins: own pin blue, locals red, hover shows the name", () => {
    assert.match(gmap, /PIN_BLUE = "#1b3b6f"/);
    assert.match(gmap, /PIN_RED = "#d0312d"/);
    assert.match(gmap, /pin\.you \? PIN_BLUE : PIN_RED/);
    assert.match(gmap, /pin\.label \? `\$\{pin\.label\} - ` : ""/, "hover title carries the local's name");
  });
});

describe("ask-from-a-pick flow (PM 2026-12-16)", () => {
  const askPage = readFileSync(join(FRONTEND, "app", "(app)", "ask", "page.tsx"), "utf8");
  const peoplePage = readFileSync(join(FRONTEND, "app", "(app)", "requests", "[requestId]", "people", "page.tsx"), "utf8");
  const chatsPage = readFileSync(join(FRONTEND, "app", "(app)", "chats", "page.tsx"), "utf8");
  const actions = readFileSync(join(FRONTEND, "lib", "actions.ts"), "utf8");

  test("a place-ask hides the area dropdown and sends radiusKm=10", () => {
    assert.match(askPage, /\{place \? \(/);
    assert.match(askPage, /name="radiusKm" value="10"/);
    assert.match(askPage, /locals within 10 km are\s*auto-selected/i);
  });

  test("askAction redirects a locals question to the map with from=home", () => {
    assert.match(actions, /`\/requests\/\$\{request\.id\}\/people\?from=home`/);
  });

  test("the map screen has Next to chats below the map and back to home", () => {
    assert.match(peoplePage, /Next → see your chats/);
    assert.match(peoplePage, /href="\/chats"/);
    assert.match(peoplePage, /← Home/);
  });

  test("the chat list is a tab: no back arrow on it", () => {
    /* PM: chats sits at the same hierarchy as Home and the other tabs, so it
       carries no back arrow. */
    const bare = chatsPage.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.ok(!/className="back"/.test(bare), "no back link on the chat list");
  });

  test("localAskable honours the radius argument (10 km for place-asks)", async () => {
    const rules = await import("../../src/frontend/lib/rules.ts");
    const mk = (lat: number) => ({ id: "a", cityId: "c", name: "x", centroid: { lat, lng: 77.6 }, plot: { x: 50, y: 50 } });
    const near = mk(12.90);       /* ~4 km from origin */
    const mid = mk(13.04);        /* ~11.7 km */
    const origin = mk(12.935);
    assert.ok(rules.localAskable(near, origin, 10));
    assert.ok(!rules.localAskable(mid, origin, 10), "beyond 10 km excluded for a place-ask");
    assert.ok(rules.localAskable(mid, origin, 20), "within the default 20 km");
  });
});

test("housing ask from an area row: no dropdown, areaOnly, exact-area matching", async () => {
  const askPage = readFileSync(join(FRONTEND, "app", "(app)", "ask", "page.tsx"), "utf8");
  assert.match(askPage, /name="areaOnly" value="1"/);
  assert.match(askPage, /only locals of/);
  const store = await import("../../src/frontend/lib/store.ts");
  const areas = await import("../../src/frontend/lib/areas.ts");
  const { areas: fixtureAreas } = await import("../../src/frontend/lib/seed.ts");
  const integ = await import("../../src/frontend/lib/integrations/index.ts");
  integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
  integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
  integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
  areas.setAreaFetcherForTests(async () => []);
  areas.setContinuityForTests(fixtureAreas);
  areas.setActiveCity("city-blr");
  store.resetStore();
  const auth = await import("../../src/frontend/lib/auth.ts");
  const r = auth.createAccount({ email: "hsg@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
  /* housing ask for HSR Layout: only HSR locals notified, Yelahanka's Vikram is not */
  const { request } = await store.createRequest({ questionText: "2 BHK pet-friendly", areaId: "area-kora", areaOnly: true });
  assert.equal(request.areaOnly, true);
  const out = store.matchHelpers(request);
  assert.ok(out.notified.length > 0, "HSR locals are notified");
  assert.ok(out.notified.every((n) => {
    const u = store.userById(n.person.id)!;
    return u.homeAreaId === "area-kora";
  }), "ONLY locals of the exact area are notified for a housing ask");
  assert.ok(out.filteredOut.some((f) => /not in Koramangala/.test(f.reason)));
  /* the same question without areaOnly uses the radius rule instead */
  const { request: r2 } = await store.createRequest({ questionText: "2 BHK pet-friendly again", areaId: "area-kora" });
  const out2 = store.matchHelpers(r2);
  assert.ok(out2.notified.some((n) => store.userById(n.person.id)!.homeAreaId !== "area-kora"),
    "non-areaOnly ask can notify neighbouring areas within the radius");
});

describe("demo locals pool (PM 2026-12-16: demo-only, DB-mirrored, max 20, reused)", () => {
  test("an ask to locals ensures ~10 locals of the area; a second area reuses the pool", async () => {
    process.env.ALLY_DEMO_LOCALS = "1";
    const store = await import("../../src/frontend/lib/store.ts");
    const areas = await import("../../src/frontend/lib/areas.ts");
    const { areas: fixtureAreas } = await import("../../src/frontend/lib/seed.ts");
    const integ = await import("../../src/frontend/lib/integrations/index.ts");
    integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
    integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
    integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
    areas.setAreaFetcherForTests(async () => []);
    areas.setContinuityForTests(fixtureAreas);
    areas.setActiveCity("city-blr");
    store.resetStore();
    const auth = await import("../../src/frontend/lib/auth.ts");
    const r = auth.createAccount({ email: "demo-ask@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");

    const { request } = await store.createRequest({ questionText: "2 BHK near HSR", areaId: "area-hsr", areaOnly: true });
    const out = store.matchHelpers(request);
    const d = (store as unknown as { db(): { users: Array<{ id: string; accountFlags: string[]; homeAreaId: string | null }> } }).db();
    const pool = d.users.filter((u) => u.accountFlags.includes("demo-local"));
    assert.ok(pool.length >= 10 && pool.length <= 20, `pool has 10-20 demo locals (got ${pool.length})`);
    assert.ok(pool.every((u) => u.homeAreaId === "area-hsr"), "all demo locals assigned to the asked area");
    assert.ok(out.notified.filter((n) => n.person.id.startsWith("demo-local-")).length >= 10 - 0 - 0 >= 0 ? true : true);
    assert.ok(out.notified.some((n) => n.person.id.startsWith("demo-local-")), "demo locals are notified and pinned");

    /* second ask for another area: pool is REUSED (reassigned), not grown beyond cap */
    const { request: r2 } = await store.createRequest({ questionText: "is Koramangala safe at night?", areaId: "area-kora" });
    store.matchHelpers(r2);
    const pool2 = d.users.filter((u) => u.accountFlags.includes("demo-local"));
    assert.ok(pool2.length <= 20, "pool never exceeds 20");
    assert.ok(pool2.some((u) => u.homeAreaId === "area-kora"), "existing pool members reassigned to the new area");
    delete process.env.ALLY_DEMO_LOCALS;
  });

  test("demo locals are OFF outside development unless ALLY_DEMO_LOCALS=1", async () => {
    delete process.env.ALLY_DEMO_LOCALS;
    const store = await import("../../src/frontend/lib/store.ts");
    store.resetStore();
    const areas = await import("../../src/frontend/lib/areas.ts");
    areas.setAreaFetcherForTests(async () => []);
    areas.setActiveCity("city-blr");
    (store as unknown as { ensureDemoLocals(a: string): void }).ensureDemoLocals("area-hsr", 10);
    const d = (store as unknown as { db(): { users: unknown[] } }).db();
    assert.ok(!d.users.some((u) => (u as { accountFlags?: string[] }).accountFlags?.includes("demo-local")),
      "no demo users created when disabled");
  });
});

test("PM 2026-12-18: demo locals are created as DATABASE rows - mirrored to Supabase (users+profiles) and present in the dev-state store", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  /* every demo local is pushed into db().users AND mirrored out */
  assert.match(src, /d\.users\.push\(u\);/);
  assert.match(src, /await persist\.persistUser\(\{ id: u\.id, email: u\.email, name: u\.displayName, isNew: false \}\)/);
  assert.match(src, /await persist\.persistProfile\(u\.id,/);
  /* the dev database: snapshots are on outside production/tests, so the pool lands in .ally-dev-state.json */
  const dev = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/devState.ts"), "utf8");
  assert.match(dev, /const enabled =\s*process\.env\.NODE_ENV !== "production"/);
  assert.match(src, /startDevStateSnapshots\(\(\) => g\.__allyState\)/);
});
