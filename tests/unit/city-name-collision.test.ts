/* PM report 2026-12-21, with the Home screenshot: the person typed their
   own landmark - "Sri Gnana Saraswathi Devasthanam", which IS Basar's
   temple - and Home said

     "Ally couldn't find Sri Gnana Saraswathi Devasthanam on the map, so
      there's nothing to curate around it yet."

   with all three rails empty.

   THE LANDMARK WAS NEVER THE PROBLEM. THE CITY WAS.

   There is a Basar in Arunachal Pradesh and a Basar in Telangana. The
   temple is in the Telangana one, at 18.878, 77.956. Ally had registered
   the city at 27.983, 94.690 - the Arunachal one, about a thousand
   kilometres north - so every pin fell outside the city box: the
   landmark could not be placed, no area resolved, and all three rails
   came back empty. The area dropdown had been filling with Arunachal
   villages too.

   THREE PLACES DROPPED THE STATE, and all three had to be fixed:

     1. The onboarding cascade asks for the state and THEN the city, and
        then threw the state away - it was local UI state, never stored.
     2. baselineCoordsFor(name) scanned the states in object order and
        returned the first name match.
     3. registerLiveCity keyed the live registry on the NAME ALONE and
        returns an existing entry untouched by design - so whichever
        Basar was registered first won for the life of the process, and
        no later correction could dislodge it.

   Run: node --test tests/unit/city-name-collision.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerLiveCity, cityByName, resetLiveCitiesForTests } from "../../src/frontend/lib/cities.ts";
import { baselineCoordsFor } from "../../src/frontend/lib/stateCities.ts";

const at = (...p: string[]) => join(import.meta.dirname, "..", "..", ...p);

describe("two cities that share a name are two cities", () => {
  test("THE REPORTED COLLISION: both Basars can exist at once", () => {
    resetLiveCitiesForTests();
    const tg = registerLiveCity({ name: "Basar", state: "Telangana", lat: 18.88, lng: 77.95 });
    const ar = registerLiveCity({ name: "Basar", state: "Arunachal Pradesh", lat: 27.98, lng: 94.69 });
    assert.notEqual(tg.id, ar.id, "the second registration returned the FIRST city");
    assert.equal(tg.state, "Telangana");
    assert.equal(ar.state, "Arunachal Pradesh");
    assert.ok(Math.abs(tg.bbox.south - 18.63) < 0.01, "and it kept its own position");
  });

  test("a named state picks the right one", () => {
    resetLiveCitiesForTests();
    registerLiveCity({ name: "Basar", state: "Arunachal Pradesh", lat: 27.98, lng: 94.69 });
    registerLiveCity({ name: "Basar", state: "Telangana", lat: 18.88, lng: 77.95 });
    assert.equal(cityByName("Basar, Telangana")?.state, "Telangana");
    assert.equal(cityByName("Basar, Arunachal Pradesh")?.state, "Arunachal Pradesh");
  });

  test("a bare name still answers, as it always did", () => {
    resetLiveCitiesForTests();
    registerLiveCity({ name: "Basar", state: "Arunachal Pradesh", lat: 27.98, lng: 94.69 });
    assert.equal(cityByName("Basar")?.state, "Arunachal Pradesh");
  });

  test("and a state that does not match is still no match", () => {
    resetLiveCitiesForTests();
    registerLiveCity({ name: "Basar", state: "Telangana", lat: 18.88, lng: 77.95 });
    assert.equal(cityByName("Basar, Kerala"), undefined);
  });
});

describe("the baseline prefers the state the person picked", () => {
  test("it takes a state, and their own comes first", () => {
    assert.equal(baselineCoordsFor.length, 2, "name and state");
    /* Both Basars: the LGD list has only the Arunachal one, which is
       exactly why the baseline alone cannot settle it - see the store. */
    assert.equal(baselineCoordsFor("Basar")?.state, "Arunachal Pradesh");
  });

  test("a city that IS in their state resolves there", () => {
    assert.equal(baselineCoordsFor("Adilabad", "Telangana")?.state, "Telangana");
  });
});

describe("and the store geocodes with their state when the baseline cannot help", () => {
  const STORE = readFileSync(at("src", "frontend", "lib", "store.ts"), "utf8");

  test("establishCity takes the state", () => {
    assert.match(STORE, /export async function establishCity\(\s*\n?\s*cityName: string, inState\?: string,/);
  });

  test("their state outranks the baseline's guess, and the baseline having nothing", () => {
    assert.match(STORE, /if \(state && \(!live \|\| stateCities\.stateNameKey\(live\.state\) !== stateCities\.stateNameKey\(state\)\)\) \{/);
    assert.match(STORE, /const at = await stateCities\.geocodeCity\(name, state\);/);
  });

  test("a failed geocode leaves the old answer alone - a typo is no worse off", () => {
    assert.match(STORE, /if \(at\) live = \{ name, state, lat: at\.lat, lng: at\.lng \};/);
  });

  test("a registry city in another state is not this person's city", () => {
    assert.match(STORE, /if \(c && state && c\.state && stateCities\.stateNameKey\(c\.state\) !== stateCities\.stateNameKey\(state\)\) c = undefined;/);
  });
});

describe("the cascade stores the state it asked for", () => {
  const PAGE = readFileSync(at("src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
  const ROUTE = readFileSync(at("src", "frontend", "app", "api", "onboarding", "complete", "route.ts"), "utf8");

  test("picking either half writes city_state", () => {
    assert.match(PAGE, /onValue=\{\(c\) => \{ setDraft\(c\); if \(cityState\) setAnswers\(\(a\) => \(\{ \.\.\.a, city_state: cityState \}\)\); \}\}/);
    assert.match(PAGE, /onState=\{\(st\) => \{ setCityState\(st\); if \(st\) setAnswers\(\(a\) => \(\{ \.\.\.a, city_state: st \}\)\); \}\}/);
  });

  test("and the complete route passes it to establishCity", () => {
    assert.match(ROUTE, /\(answers as Record<string, string>\)\.city_state,/);
  });
});
