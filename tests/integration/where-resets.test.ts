/* THE LATEST GESTURE WINS, AND THE OTHER TWO GO BLANK.
 
   PM 2026-12-20 set it out as six transitions, which is every ordered pair
   of the three controls:
 
     area      -> landmark   the dropdown returns to "Choose an area"
     area      -> where am I the dropdown returns to "Choose an area"
     landmark  -> area       the landmark box empties
     landmark  -> where am I the landmark box empties
     where am I-> area       the fetched position is dropped
     where am I-> landmark   the fetched position is dropped
 
   Each is checked on BOTH sides, because either alone is a half-truth: the
   server decides what curation runs on, and the client decides what the
   person sees in the two controls they did not just touch. A dropdown still
   showing an area while curation runs on a landmark is the bug, whichever
   layer caused it. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

const SELECT = readFileSync(join(import.meta.dirname, "..", "..",
  "src", "frontend", "components", "AreaSelect.tsx"), "utf8");

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({
    email: `wr-${Math.random().toString(36).slice(2, 8)}@example.in`,
    password: "ally-demo-password", via: "email",
  });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
});

const two = () => {
  const all = areas.areasSnapshot();
  assert.ok(all.length >= 2, "two areas are needed to switch between");
  return [all[0]!, all[1]!] as const;
};
/* What each control shows, as the screen would read it. */
const shows = () => ({
  dropdown: store.selectedAreaId(),
  landmark: store.currentUser().searchLandmark,
  origin: store.searchOrigin(),
  heldPoints: store.heldOriginPointCountForTests(),
});

describe("starting from an area pick", () => {
  test("-> landmark: the dropdown returns to 'Choose an area'", () => {
    const [a, b] = two();
    store.setSearchArea(a.id, 1);
    assert.equal(shows().dropdown, a.id, "the pick shows while it is the latest gesture");

    store.setSearchFromLandmark("Tibet Road", b.id, 2);
    const s = shows();
    assert.equal(s.dropdown, "", "the dropdown must show nothing chosen");
    assert.equal(s.origin, "landmark");
    assert.equal(s.landmark, "Tibet Road");
    assert.equal(store.searchAreaId(), b.id, "curation runs on the landmark's own area");
  });

  test("-> where am I: the dropdown returns to 'Choose an area'", () => {
    const [a, b] = two();
    store.setSearchArea(a.id, 1);
    assert.equal(store.setSearchFromPosition(b.id, 2), true);
    const s = shows();
    assert.equal(s.dropdown, "", "the dropdown must show nothing chosen");
    assert.equal(s.origin, "position");
    assert.equal(s.landmark, null);
  });
});

describe("starting from a landmark", () => {
  test("-> area: the landmark box empties", () => {
    const [a, b] = two();
    store.setSearchFromLandmark("Tibet Road", a.id, 1);
    assert.equal(shows().landmark, "Tibet Road");

    store.setSearchArea(b.id, 2);
    const s = shows();
    assert.equal(s.landmark, null, "the landmark box must be blank");
    assert.equal(s.dropdown, b.id, "and the new pick shows in the dropdown");
    assert.equal(s.origin, "area");
  });

  test("-> where am I: the landmark box empties", () => {
    const [a, b] = two();
    store.setSearchFromLandmark("Tibet Road", a.id, 1);
    assert.equal(store.setSearchFromPosition(b.id, 2), true);
    const s = shows();
    assert.equal(s.landmark, null, "the landmark box must be blank");
    assert.equal(s.dropdown, "");
    assert.equal(s.origin, "position");
  });
});

describe("starting from a fetched position", () => {
  test("-> area: the position is dropped", () => {
    const [a, b] = two();
    assert.equal(store.setSearchFromPosition(a.id, 1), true);
    store.holdSearchOriginPoint({ lat: 12.9352, lng: 77.6245 });
    assert.equal(shows().heldPoints, 1, "it is the origin while it is the latest gesture");

    store.setSearchArea(b.id, 2);
    const s = shows();
    assert.equal(s.origin, "area");
    assert.equal(s.dropdown, b.id);
    assert.equal(s.heldPoints, 0, "the coordinate must be gone, not merely unused");
  });

  test("-> landmark: the position is dropped", () => {
    const [a, b] = two();
    assert.equal(store.setSearchFromPosition(a.id, 1), true);
    store.holdSearchOriginPoint({ lat: 12.9352, lng: 77.6245 });

    store.setSearchFromLandmark("Tibet Road", b.id, 2);
    const s = shows();
    assert.equal(s.origin, "landmark");
    assert.equal(s.landmark, "Tibet Road");
    assert.equal(s.dropdown, "");
    assert.equal(s.heldPoints, 0, "the coordinate must be gone, not merely unused");
  });
});

describe("the screen resets the other two controls, not only the server", () => {
  test("picking an area blanks the landmark box on the spot", () => {
    const onChange = /onChange=\{\(e\) => \{[\s\S]*?areaFormRef\.current\?\.requestSubmit\(\);/.exec(SELECT)?.[0] ?? "";
    assert.ok(onChange, "the dropdown's onChange must be findable");
    assert.match(onChange, /landmarkRef\.current\.value = ""/,
      "the landmark box must empty on the pick, not after the round trip");
    assert.match(onChange, /suppressLandmarkBlur\.current = true/,
      "and its blur must not then submit the text that was just cleared");
  });

  test("typing a landmark resets the dropdown on the spot", () => {
    const onInput = /onInput=\{\(\) => \{[\s\S]*?\n            \}\}/.exec(SELECT)?.[0] ?? "";
    assert.ok(onInput, "the landmark's onInput must be findable");
    assert.match(onInput, /setChosen\(""\)/, "the dropdown must show nothing chosen");
    assert.match(onInput, /forgetPick\(\)/,
      "and the remembered pick must go, or a re-render restores it");
  });

  test("tapping 'where am I' resets both", () => {
    const fn = /function useMyLocation\(\)[\s\S]*?\n  \}/.exec(SELECT)?.[0] ?? "";
    assert.ok(fn, "useMyLocation must be findable");
    assert.match(fn, /landmarkRef\.current\.value = ""/, "the landmark box empties");
    assert.match(fn, /setChosen\(""\)/, "the dropdown shows nothing chosen");
    assert.match(fn, /forgetPick\(\)/, "and the remembered pick goes with it");
  });

  test("a remembered pick cannot outlive the gesture that made it", () => {
    /* The dropdown restores its last pick from sessionStorage when the
       server sends no area - which is exactly what a landmark and a
       position both send. forgetPick() on those two paths is the only
       thing stopping the old area reappearing under the new origin. */
    const restores = /return storedPick\(\)\?\.id \?\? "";/.test(SELECT);
    assert.ok(restores, "the restore path must exist for this test to matter");
    assert.equal((SELECT.match(/forgetPick\(\)/g) ?? []).length >= 3, true,
      "all three paths that end a pick must forget it");
  });
});

describe("a gesture that does not happen resets nothing", () => {
  test("a failed 'where am I' leaves the landmark box as it was", () => {
    /* useMyLocation emptied the box at the top of the function, before it
       knew whether the browser would answer. Deny the permission, or let
       it time out, and the person was left looking at a blank landmark box
       while curation still ran on the landmark they had typed - the screen
       and the server disagreeing about where they are.

       Note the asymmetry that gave it away: setChosen("")/forgetPick() are
       correctly inside the SUCCESS callback. Only the landmark box was
       cleared optimistically. */
    const fn = /function useMyLocation\(\)[\s\S]*?\n  \}/.exec(SELECT)?.[0] ?? "";
    assert.ok(fn, "useMyLocation must be findable");
    assert.match(fn, /const previousLandmark/,
      "the box's value must be remembered before it is cleared");
    const restores = (fn.match(/restoreLandmark\(\)/g) ?? []).length;
    assert.ok(restores >= 2,
      `both failure paths must put it back - no geolocation, and the error callback (found ${restores})`);
  });
});

describe("the blur guard cannot swallow a real landmark", () => {
  test("focusing the box clears the suppression a dropdown pick left behind", () => {
    /* suppressLandmarkBlur is set by the dropdown's onChange and cleared
       only by the next blur. So: pick an area (flag set), then click into
       the landmark box, type, and blur - that blur is the person finishing
       a landmark, and it was being swallowed. They had to type it twice.

       Focusing the box is unambiguous: any blur after it is theirs. */
    assert.match(SELECT, /onFocus=\{\(\) => \{ suppressLandmarkBlur\.current = false; \}\}/,
      "the guard must not outlive the gesture that set it");
  });
});
