/* PM 2026-12-20: "If user selects area in the dropdown ... recommendation
   displayed ... selected dropdown value must REMAIN SELECTED, unless user
   enters a new value in landmark textbox or taps 'where am I' or selects
   another dropdown value."
 
   Three things, and only those three, may change what the dropdown shows.
   Everything else - the curation coming back, a like, a dislike, a bookmark,
   a rail rebuilding - must leave it exactly where the person put it.
 
   This has bitten twice before (PM 2026-12-15 and 2026-12-16: "Devi nagar
   was selected from the dropdown yet not retained"), because the control is
   client state fed by a server value that is momentarily empty during a
   re-render. The guards are tested here so a third report is a test failure
   first. */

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
    email: `dd-${Math.random().toString(36).slice(2, 8)}@example.in`,
    password: "ally-demo-password", via: "email",
  });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
});

const anArea = () => areas.areasSnapshot()[0]!;

describe("the pick survives everything that is not another where-gesture", () => {
  test("it survives the curation being built", async () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    await store.essentials();
    await store.forYou();
    assert.equal(store.selectedAreaId(), a.id,
      "the curation coming back must not unpick the area");
  });

  test("it survives a like, and the rail rebuild a like triggers", async () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    const picks = await store.forYou();
    if (picks[0]) store.recordFeedback(picks[0].id, "like", null);
    await store.forYou();
    assert.equal(store.selectedAreaId(), a.id, "a like must not unpick the area");
  });

  test("it survives a bookmark", async () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    const picks = await store.forYou();
    if (picks[0]) store.recordFeedback(picks[0].id, "save", null);
    assert.equal(store.selectedAreaId(), a.id);
  });

  test("picking the SAME area again leaves it picked", () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    store.setSearchArea(a.id, 2);
    assert.equal(store.selectedAreaId(), a.id);
  });
});

describe("and is replaced by exactly the three gestures that should replace it", () => {
  test("another area", () => {
    const [a, b] = areas.areasSnapshot();
    store.setSearchArea(a!.id, 1);
    store.setSearchArea(b!.id, 2);
    assert.equal(store.selectedAreaId(), b!.id);
  });

  test("a landmark", () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    store.setSearchFromLandmark("Tibet Road", a.id, 2);
    assert.equal(store.selectedAreaId(), "");
  });

  test("where am I", () => {
    const a = anArea();
    store.setSearchArea(a.id, 1);
    store.setSearchFromPosition(a.id, 2);
    assert.equal(store.selectedAreaId(), "");
  });
});

describe("the control holds the pick through an empty server value", () => {
  test("an empty 'current' never blanks a pick the person just made", () => {
    /* The reported failure: the curation took ~30 s, a re-render landed on
       an empty area value, and the dropdown snapped to "Choose an area". */
    const eff = /useEffect\(\(\) => \{\s*setChosen\(\(prev\) => \{[\s\S]*?\}, \[current\]\);/.exec(SELECT)?.[0] ?? "";
    assert.ok(eff, "the retention effect must be findable");
    assert.match(eff, /if \(current !== ""\) return current;/, "a real server value always wins");
    assert.match(eff, /if \(prev !== ""\) return prev;/,
      "but an empty one must not overwrite what is on screen");
    assert.match(eff, /storedPick\(\)\?\.id/, "and a remount restores the session's pick");
  });

  test("the pick is remembered the moment it is made", () => {
    assert.match(SELECT, /if \(e\.target\.value\) rememberPick\(e\.target\.value, label\);/);
    assert.match(SELECT, /else forgetPick\(\);/, "choosing the blank option forgets it");
  });

  test("the label survives a live area list that lost the id", () => {
    /* A controlled <select> whose value matches no option displays the
       FIRST one - "Choose an area" - so the pick renders its own option. */
    assert.match(SELECT, /chosen !== "" && !areas\.some\(\(a\) => a\.id === chosen\)/);
  });
});

describe("the pick survives the live option-list replacement", () => {
  test("an inline ref re-asserts the controlled value on every render", () => {
    /* The areas are fetched live, so the <option> set can be replaced
       under a mounted select; the browser then drops the selection to the
       first option and React (seeing no value change) does not rewrite the
       DOM - the dropdown read "Choose an area" after the curation loaded.
       The inline ref runs each render and re-asserts the pick. */
    assert.match(SELECT, /value=\{chosen\}/);
    assert.match(SELECT, /ref=\{\(el\) => \{ if \(el && chosen\) el\.value = chosen; \}\}/,
      "the select re-applies the chosen value on every render, so a replaced option list cannot blank it");
  });
});
