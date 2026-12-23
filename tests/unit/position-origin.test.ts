/* PM 2026-12-20: tapping "where am I" must curate from THE COORDINATES THE
   BROWSER GAVE, judged against the profile built at onboarding.
 
   The position path had the same gap the landmark path had: the browser
   hands over an exact point, it is reverse-geocoded to an area, the point is
   dropped, and the places search, the travel times and therefore every
   distance the Picks writer weighs are measured from that AREA'S CENTROID.
   Standing at one edge of a neighbourhood gave the same curation as standing
   at the other.
 
   It differs from a landmark in one way that matters. A landmark's words are
   stored, so its point can be re-derived at build time. A position's
   coordinate is the ONLY input and is never stored - so it is handed to the
   transient origin store at the moment of the tap, and if it expires before
   the build, the origin falls back to the centroid exactly as before.
 
   R-08 is unchanged and is what the tests below enforce: the point is held
   in memory for one short window and nowhere else - not on the user record,
   not on a request (db().requests is serialised to the dev-state file), not
   mirrored, and never sent back to the browser. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const STORE = readFileSync(join(root, "lib", "store.ts"), "utf8");
const ACTIONS = readFileSync(join(root, "lib", "actions.ts"), "utf8");
const PERSIST = readFileSync(join(root, "lib", "persist.ts"), "utf8");

describe("the tapped coordinate becomes the search origin", () => {
  test("the action hands it to the transient origin store", () => {
    const fn = /export async function setSearchAreaFromPositionAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(fn, "the action must be findable");
    assert.match(fn, /holdSearchOriginPoint\(\{ lat, lng \}\)/,
      "the coordinate it already has must reach the build that searches from it");
    assert.ok(fn.indexOf("setSearchFromPosition") < fn.indexOf("holdSearchOriginPoint"),
      "the scope key must be updated BEFORE the point is filed under it");
  });

  test("the store will hold one, for the origin and nothing else", () => {
    assert.match(STORE, /export function holdSearchOriginPoint/);
    const fn = /export function holdSearchOriginPoint[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.match(fn, /originPoints\.set/, "into the same bounded, expiring map");
    assert.ok(!/currentUser\(\)\.search\w*\s*=/.test(fn),
      "it must not write the point onto the user record");
  });

  test("a position's origin is never re-derived, only held", () => {
    /* There is nothing to re-derive it FROM: unlike a landmark's words, the
       coordinate is not stored. An expired entry means the centroid. */
    const fn = /export async function searchOriginPoint[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.ok(fn, "searchOriginPoint must be findable");
    assert.match(fn, /"position"/, "the position case must be handled explicitly");
    assert.match(fn, /resolveLandmark/, "only a landmark is re-resolved");
  });
});

describe("two positions in one area are two different curations", () => {
  test("the scope key separates them, without holding a coordinate", () => {
    const fn = /export function searchScopeKey[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.ok(fn, "searchScopeKey must be findable");
    assert.match(fn, /searchSeq/,
      "each 'where' gesture is its own scope - a new position is a new place");
    assert.ok(!/lat|lng/.test(fn), "the key must never carry the coordinate itself");
  });
});

describe("R-08 still holds", () => {
  test("no coordinate is written to the user record or a request", () => {
    assert.ok(!/searchPoint|searchLat|searchLng|originPoint:/.test(STORE),
      "nothing may hold the point between requests except the expiring map");
    const row = /function requestRow[\s\S]*?\n\}/.exec(PERSIST)?.[0] ?? "";
    assert.ok(!/lat|lng|point/.test(row), "the mirrored request row must not carry it");
  });

  test("the position is still resolved to an area, and outside-city still refuses", () => {
    const fn = /export async function setSearchAreaFromPositionAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.match(fn, /resolvePosition\(\{ lat, lng \}\)/);
    assert.match(fn, /outsideCity \|\| !areaId/,
      "a position in another city must still refuse rather than snap to the nearest area");
  });

  test("the hold is bounded and expires", () => {
    assert.match(STORE, /ORIGIN_POINT_TTL_MS/);
    assert.match(STORE, /ORIGIN_POINT_MAX/);
  });
});
