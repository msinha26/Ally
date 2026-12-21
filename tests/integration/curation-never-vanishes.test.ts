/* CONSTITUTIONAL (PM 2026-12-17, reaffirmed 2026-12-20): "curation must
   NEVER vanish on like/dislike clicks."
 
   The report: like, dislike, like again a few times and all three rails go
   empty - "Nothing nearby that fits yet" - and then, on expanding the
   collapsed chatbot, THE SAME ITEMS COME BACK. Nothing had been decided
   about the curation; a reader had simply been handed a list that was not
   built yet.
 
   Both builders did this:
 
     const cached = db().requests.find((r) => r.id === id);
     if (cached) return cached.picks;          // <- empty, mid-build
     ...
     db().requests.push(req);                  // published with picks: []
     await buildPicksAsync(req, ...);          // filled seconds later
 
   The request went into the SHARED store empty, before the await. A second
   reader arriving during the build found it and returned [] at once -
   bypassing buildPicksAsync, reviveIfEmpty, the last-good list and the
   widen-and-retry, because every one of those sits after that early
   return. Expanding the chatbot revalidates /home, and by then the build
   had finished, so the items "came back".
 
   A like is what opens the window: refreshForYou() drops both lists, and
   the next render rebuilds them from live Places, Routes and Mistral calls
   - seconds, not milliseconds. The seed-backed stubs rebuild in about a
   millisecond, which is why a sequential loop never caught it and a
   concurrent one catches it every time. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({
    email: `nv-${Math.random().toString(36).slice(2, 8)}@example.in`,
    password: "ally-demo-password", via: "email",
  });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.setSearchArea(areas.areasSnapshot()[0]!.id, 1);
});

describe("a second reader never sees a half-built rail", () => {
  test("two renders at once both get the finished list", async () => {
    assert.ok((await store.forYou()).length > 0, "baseline");
    store.refreshForYou();
    const [a, b] = await Promise.all([store.forYou(), store.forYou()]);
    assert.ok(a.length > 0, "the first concurrent reader got an empty rail");
    assert.ok(b.length > 0, "the second concurrent reader got an empty rail");
    assert.deepEqual(a.map((p) => p.id), b.map((p) => p.id),
      "and both got the SAME list - one build, shared, not two races");
  });

  test("the same for Essentials", async () => {
    assert.ok((await store.essentials()).length > 0, "baseline");
    store.refreshForYou();
    const [a, b] = await Promise.all([store.essentials(), store.essentials()]);
    assert.ok(a.length > 0 && b.length > 0, "a concurrent reader got an empty Essentials rail");
  });

  test("many readers at once, as a revalidation storm would", async () => {
    await store.essentials();
    store.refreshForYou();
    const all = await Promise.all(Array.from({ length: 8 }, () => store.essentials()));
    all.forEach((r, i) => assert.ok(r.length > 0, `reader ${i} got an empty rail`));
  });
});

describe("and the sequential journey the report describes", () => {
  test("like, dislike, like again - eight rounds, nothing vanishes", async () => {
    let basics = await store.essentials();
    let picks = await store.forYou();
    assert.ok(basics.length > 0 && picks.length > 0, "baseline");

    for (let round = 1; round <= 8; round += 1) {
      const target = (round % 2 ? basics : picks)[0];
      if (target) {
        store.recordFeedback(target.id, "like", null);
        store.recordFeedback(target.id, "not_for_me", "too_far");
        store.recordFeedback(target.id, "like", null);
      }
      /* Home builds Essentials first, then For You - and the chatbot's
         own revalidation can land in the middle of either. */
      [basics, picks] = await Promise.all([store.essentials(), store.forYou()]);
      assert.ok(basics.length > 0, `Essentials emptied at round ${round}`);
      assert.ok(picks.length > 0, `For You emptied at round ${round}`);
    }
  });
});

describe("the gate itself", () => {
  test("a build in flight is checked BEFORE the cached row", async () => {
    /* The half-built row is in db().requests while the build runs, so
       reading the cache first is exactly the bug. */
    const src = readFileSync(new URL("../../src/frontend/lib/store.ts", import.meta.url), "utf8");
    const fn = /async function homeRail\([\s\S]*?\n\}/.exec(src)?.[0] ?? "";
    assert.ok(fn, "homeRail must be findable");
    assert.ok(fn.indexOf("buildsInFlight.get(id)") < fn.indexOf("db().requests.find"),
      "the in-flight check must come first");
    assert.match(fn, /finally \{ buildsInFlight\.delete\(id\); \}/,
      "a failed build must not wedge the rail forever");
  });

  test("both rails go through it", () => {
    const src = readFileSync(new URL("../../src/frontend/lib/store.ts", import.meta.url), "utf8");
    assert.equal((src.match(/return homeRail\(id, async \(\) => \{/g) ?? []).length, 2);
  });
});
