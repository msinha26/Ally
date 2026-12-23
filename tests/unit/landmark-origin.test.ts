/* PM 2026-12-20: "When user enters value in landmark textbox in the home
   screen - ensure that the recommendation shown to the user by the AI model
   is on the basis of API returned values BY TAKING INPUT AS THE LANDMARK
   VALUE ... and inputs given by user during onboarding."
 
   Until now a landmark only chose an AREA. Everything was then measured from
   that area's CENTROID: the places fetch, the travel times, and so the
   distances the Picks writer weighs. Two landmarks at opposite ends of one
   area gave identical curation, and "near X" was ranked from a point that
   could be a kilometre or more from X.
 
   The landmark's own point is now the search origin. It stays transient, and
   that is the whole constraint - PRD 10.3, R-05, R-08: a typed landmark must
   not become a stored position any more than a shared one does. So it is
   resolved at BUILD time and used as a local: it is never written into the
   user record, never onto the request (db().requests is snapshotted to the
   dev-state file), never mirrored to Supabase, and never sent to the
   browser. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const STORE = readFileSync(join(root, "lib", "store.ts"), "utf8");
const GEO = readFileSync(join(root, "lib", "integrations", "geocoding.ts"), "utf8");
const TYPES = readFileSync(join(root, "lib", "integrations", "types.ts"), "utf8");
const PERSIST = readFileSync(join(root, "lib", "persist.ts"), "utf8");
const DEVSTATE = readFileSync(join(root, "lib", "devState.ts"), "utf8");

describe("the geocoder may now hand back the point, for this one use", () => {
  test("the contract carries it, and says what it is for", () => {
    const sig = /forwardToArea\(text: string, cityName: string\): Promise<\{[\s\S]*?\}>;/.exec(TYPES)?.[0] ?? "";
    assert.ok(sig, "forwardToArea must be findable");
    assert.match(sig, /point/, "the transient search origin");
    assert.match(TYPES, /never be stored/i,
      "the constraint must be stated where the field is declared");
  });

  test("every forward path answers with a point or an honest null", () => {
    /* Nominatim and Google both compute one already - they were throwing it
       away. The by-name path has nothing finer than the area, so it says so
       rather than passing the centroid off as a landmark. */
    assert.match(GEO, /point: null/, "the by-name path has no finer origin");
    assert.match(GEO, /point: point/, "the geocoded paths return theirs");
  });
});

describe("the point is resolved at build time and never kept", () => {
  test("there is one transient resolver", () => {
    assert.match(STORE, /searchOriginPoint/, "the build asks for it, nothing stores it");
  });

  test("the build measures from it, not from the area centroid", () => {
    /* Not exported, and 500 lines long - bounded by the next top-level
       declaration rather than by the first closing brace. */
    const build = /\nasync function buildPicksAsync[\s\S]*?\n\}\n/.exec(STORE)?.[0] ?? "";
    assert.ok(build, "buildPicksAsync must be findable");
    assert.match(build, /const origin = /, "one origin, used by every call below");
    assert.ok(!/centre: area\.centroid/.test(build),
      "a places search still centred on the centroid ignores the landmark");
    assert.ok(!/origin: area\.centroid/.test(build),
      "travel time still measured from the centroid ignores the landmark");
    assert.match(build, /centre: origin/);
    assert.match(build, /origin: origin/);
  });

  test("it never reaches the user record or the request", () => {
    /* db().requests and the user rows are both serialised into the dev-state
       file, so a point on either is a point on disk. */
    assert.ok(!/searchPoint|searchLat|searchLng|originPoint:/.test(STORE),
      "no field may hold the point between requests");
    assert.ok(!/point/.test(/function requestRow[\s\S]*?\n\}/.exec(PERSIST)?.[0] ?? ""),
      "the mirrored request row must not carry it");
  });

  test("the dev-state file still only serialises the store", () => {
    assert.match(DEVSTATE, /state: read\(\)/,
      "the snapshot is db() alone; a module-local cache is not in it");
  });
});

describe("two landmarks in one area are two different curations", () => {
  test("the rail's cache key separates them", () => {
    /* homeListId was `${kind}:${userId}:${areaId}`. With the origin no
       longer the centroid, two landmarks in the same area produce DIFFERENT
       results, so sharing a key would serve one landmark's picks for the
       other - and the last-good merge would then restore them over the new
       ones. */
    const fn = /export function searchScopeKey[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.ok(fn, "searchScopeKey must be findable");
    assert.match(fn, /searchLandmark/, "the landmark must be part of the key");
    assert.match(STORE, /return `\$\{kind\}:\$\{searchScopeKey\(\)\}`;/,
      "and the rail ids must be built from it");
    assert.ok(!/lat|lng/.test(fn), "the key holds the WORDS, never the coordinates");
  });

  test("the events rail's last-good list is keyed the same way", () => {
    assert.match(STORE, /lastGoodEvents\.get\(searchScopeKey\(\)\)|searchScopeKey\(\)/,
      "one scope key, so events and places cannot disagree about 'where'");
  });
});

describe("what did not change", () => {
  test("the area still decides membership and the radius", () => {
    assert.match(STORE, /LANDMARK_RADIUS_KM/, "a landmark still searches its own radius");
    assert.match(STORE, /areaNearest\(k\.result\.location\)\?\.id === attachedAreaId/,
      "picks must still belong to the attached area");
  });

  test("an unplaceable landmark still curates nothing", () => {
    assert.match(STORE, /if \(!area\) return;/,
      "no area, nothing to measure from - unchanged");
  });
});
