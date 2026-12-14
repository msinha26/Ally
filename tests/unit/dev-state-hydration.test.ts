/* Boot hydration of the dev snapshot. PM 2026-12-10, instruction verbatim:
   "Do end to end testing and enaure all the features are working as
   expected and that here are no bugs" (typos enaure and here kept in the
   quote).

   The end-to-end pass surfaced one real defect, in the dev server's own
   log on GET /plan:

     TypeError: Cannot read properties of undefined (reading 'find')
       at ensureCityPlanContent (lib/store.ts)

   The snapshot on disk was written by a build before the cityPlanContent
   key existed; the snapshot VERSION never moved, so the boot accepted the
   stale shape and db().cityPlanContent was undefined. Pinned here:
   1. hydrateLoadedState lays a stale snapshot over the fresh defaults:
      every key the snapshot has wins (the signed-up account survives,
      PM 2026-12-08), every key it predates gets the default, so the
      hydrated state never misses a top-level key.
   2. The plan's reads never assume the key: with the key deleted out of
      the live state (the exact stale shape from the log),
      ensureCityPlanContent, a fact answer and planView all run without
      throwing, and the key is an array again afterwards. */

import { test, describe, beforeEach } from "node:test";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as seed from "../../src/frontend/lib/seed.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

function asNewcomer(): string {
  const r = auth.createAccount({ email: `hyd-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  return r.account.userId;
}

beforeEach(() => {
  store.resetStore();
  asNewcomer();
});

describe("a stale dev snapshot can never break a boot (PM 2026-12-10)", () => {
  test("hydrateLoadedState fills every key the snapshot predates", () => {
    const fresh = store.db(); /* after resetStore: a full fresh build */
    const hydrated = store.hydrateLoadedState({} as never);
    assert.deepEqual(
      Object.keys(hydrated).sort(),
      Object.keys(fresh).sort(),
      "the hydrated state has every top-level key of a fresh build",
    );
    assert.deepEqual(hydrated.cityPlanContent, []);
    assert.deepEqual(hydrated.accounts, []);
  });

  test("everything the snapshot has wins over the defaults", () => {
    const account = { id: "acct-1", email: "meha@example.in" } as never;
    const hydrated = store.hydrateLoadedState({ accounts: [account], seq: 42 } as never);
    assert.equal(hydrated.accounts.length, 1);
    assert.equal((hydrated.accounts[0] as { email: string }).email, "meha@example.in", "the signed-up account survives the boot (PM 2026-12-08)");
    assert.equal(hydrated.seq, 42);
    assert.deepEqual(hydrated.cityPlanContent, [], "the predated key still gets the fresh default");
  });
});

describe("the GET /plan crash shape cannot 500 the plan (dev log 2026-12-10)", () => {
  test("ensureCityPlanContent, a fact answer and planView survive a missing key", async () => {
    /* The registry serves no areas until it knows the city (2026-12-13:
       no Bengaluru default). The test hook marks it, which is what the
       suites that are ABOUT Bengaluru's registry use. */
    /* The continuity areas are no longer merged in by production code (PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION /
   AREA/ CITY"). This suite's fixture lives in those Bengaluru areas, so
   it installs them itself rather than inheriting them from the app. */
areas.setContinuityForTests(fixtureAreas);
/* There is no default city any more, so the suite names its own. */
areas.setActiveCity("city-blr");
areas.setAreaFetcherForTests(async () => []);
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout" }, "");
    /* The exact stale shape from the dev-server log: the key is gone. */
    delete (store.db() as unknown as Record<string, unknown>).cityPlanContent;
    assert.equal((store.db() as unknown as Record<string, unknown>).cityPlanContent, undefined);
    await store.ensureCityPlanContent(); /* must not throw */
    assert.ok(Array.isArray(store.db().cityPlanContent), "the key is an array again");
    assert.equal(store.db().cityPlanContent.length, 1);
    assert.equal(store.db().cityPlanContent[0].asOf, seed.TODAY());
    const { request } = await store.createRequest({ questionText: "how do I open an electricity account", areaId: "area-kora" });
    assert.equal(request.status, "answered", "the fact-answer path ran on the rebuilt key");
    const pv = store.planView(); /* must not throw */
    assert.ok(pv.groups.length > 0, "the plan view renders");
  });

  test("the crash quote and the key guard are pinned in the store", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/frontend/lib/store.ts"), "utf8");
    assert.match(src, /Cannot read\s+properties of undefined \(reading 'find'\)/, "the dev-log crash quote must sit at the guard");
    assert.match(src, /cityPlanContent \?\? \[\]/, "the plan reads must not assume the key exists");
  });
});
