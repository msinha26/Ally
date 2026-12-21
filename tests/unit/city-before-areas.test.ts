/* PM 2026-12-13: "REMOVE ALL DEFAULTS TO Bengaluru".

   The defaults were never the whole bug - the ORDER was. getAreas() runs
   at the start of a request, while applyOnboardingAnswers settled the
   city halfway through it, so the warm-up always fetched for whatever
   city was already active. With a default that was Bengaluru's list,
   handed to whoever asked. Without one it is nothing at all, and a home
   area cannot be resolved by name on the very request that first learns
   the city.

   So the city is settled FIRST, then its areas are warmed, then the
   answers are applied. Being async, that step can also do what the
   synchronous path never could: geocode a city the bundled LGD list
   knows by name but not by position - which is every small city, and the
   reason Mamit never became a city at all. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const AREAS = readFileSync(join(F, "lib/areas.ts"), "utf8");
const STORE = readFileSync(join(F, "lib/store.ts"), "utf8");
const ROUTE = readFileSync(join(F, "app/api/onboarding/complete/route.ts"), "utf8");
const bare = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function freshPerson() {
  store.resetStore();
  const r = auth.createAccount({ email: "nocity@test.com", password: "Correct-Horse-9", via: "email" });
  if ("error" in r) throw new Error(r.error);
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

describe("no city means no areas - never another city's", () => {
  test("a person whose city is unset is served nothing", () => {
    freshPerson();
    assert.equal(areas.activeCityIsKnown(), false, "the registry knows it has no city");
    assert.deepEqual(areas.areasSnapshot(), [],
      "Bengaluru's list handed to someone in Mizoram is the bug this closes");
  });

  test("the production default is gone from both places it lived", () => {
    const code = bare(STORE);
    assert.ok(!/setActiveCity\([^)]*CITIES\[0\]/.test(code),
      "setActingUser must not fall through to the first city in the list");
    assert.match(code, /areas\.setActiveCity\(.*\?\? ""\)/,
      "no city means the empty string, which the registry reads as unknown");
    assert.match(bare(AREAS), /let activeCityKnown = false;/,
      "and a process that has not been told starts out not knowing");
  });

  test("the only Bengaluru defaults left are the test hooks, and they say so", () => {
    for (const fn of ["setAreaFetcherForTests", "resetAreasForTests"]) {
      const at = AREAS.indexOf(`export function ${fn}`);
      assert.ok(at > 0, `${fn} must exist`);
      assert.ok(AREAS.slice(at - 600, at + 400).includes("TEST-ONLY"),
        `${fn}'s Bengaluru default must be marked test-only`);
    }
  });
});

describe("the city is settled before its areas are warmed", () => {
  test("establishCity sets the person's city and points the registry at it", async () => {
    freshPerson();
    const c = await store.establishCity("Bengaluru");
    assert.ok(c, "a registry city must resolve with no network at all");
    assert.equal(store.currentUser().cityId, c!.id);
    assert.equal(areas.activeCityIsKnown(), true);
  });

  test("a name nothing can place sets NO city, rather than someone else's", async () => {
    freshPerson();
    const c = await store.establishCity("Narnia");
    assert.equal(c, undefined);
    assert.equal(store.currentUser().cityId ?? "", "", "no city is better than the wrong one");
    assert.deepEqual(areas.areasSnapshot(), []);
  });

  test("an empty name is harmless", async () => {
    freshPerson();
    assert.equal(await store.establishCity(""), undefined);
    assert.equal(await store.establishCity("   "), undefined);
  });

  test("it can geocode, which the synchronous path never could", () => {
    const fn = STORE.slice(STORE.indexOf("export async function establishCity"));
    assert.match(fn.slice(0, 2400), /geocodeCity/,
      "a bundled city with a name and no position is why Mamit never registered");
    assert.match(fn.slice(0, 2400), /registerLiveCity/);
  });

  test("the route does city, then areas, then answers - in that order", () => {
    const r = bare(ROUTE);
    const city = r.indexOf("applyCity(");
    const warm = r.indexOf("areas.getAreas()");
    const apply = r.indexOf("applyOnboardingAnswers(");
    assert.ok(city > 0 && warm > 0 && apply > 0, "all three steps must be present");
    assert.ok(city < warm, "the city is settled before its areas are fetched");
    assert.ok(warm < apply, "and the areas are warm before any name is resolved against them");
  });
});
