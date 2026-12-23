/* PM report 2026-12-20: "User selected 'Chhawla' from the curation
   dropdown but the selected dropdown value was not retained after
   displaying curation for it."
 
   AN AREA'S ID DEPENDS ON WHICH SOURCE ANSWERED THAT FETCH.
 
     Overpass answers  ->  area-osm-<osmId>
     Google answers    ->  area-g-<name-key>      (osmId is null)
 
   The same neighbourhood, two ids. And the Overpass mirrors fail
   routinely - all four failed in about twelve seconds while this was
   being investigated - so the city list is rebuilt from Google, every id
   in it changes, and anything holding the old one is now holding a dead
   reference. areaById was an exact match with no fallback, so:
 
     - the dropdown's value matches no option, and the pick looks lost;
     - buildPicksAsync does `if (!area) return;` and the rails come back
       EMPTY - a second, independent cause of the vanish;
     - the housing anchor and the home area have the same exposure.
 
   The id scheme is left alone here (stored ids, and the area_id on every
   mirrored request, all point at the old shape). Instead the lookup
   heals: an id this process has seen before is remembered with its name,
   and a miss resolves by name against the current list. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import * as areas from "../../src/frontend/lib/areas.ts";

const CITY = "city-blr";
const overpass = [
  { osmId: 777, name: "Chhawla", lat: 28.56, lng: 77.0 },
  { osmId: 778, name: "Dwarka", lat: 28.59, lng: 77.04 },
];
/* The same two areas, as the Google fallback returns them: no osmId. */
const google = [
  { osmId: null, name: "Chhawla", lat: 28.561, lng: 77.001 },
  { osmId: null, name: "Dwarka", lat: 28.591, lng: 77.041 },
];

/* resetAreasForTests clears the injected fetcher, so it goes FIRST. */
async function listFrom(raw: typeof overpass) {
  areas.resetAreasForTests(CITY, []);
  areas.setAreaFetcherForTests(async () => raw);
  await areas.getAreas();
}

describe("the two sources mint different ids for one area", () => {
  test("which is the whole problem", async () => {
    await listFrom(overpass);
    const fromOsm = areas.areaByName("Chhawla")!.id;
    await listFrom(google);
    const fromGoogle = areas.areaByName("Chhawla")!.id;
    assert.notEqual(fromOsm, fromGoogle,
      "if these ever match, this test is no longer describing the code");
    assert.match(fromOsm, /^area-osm-/);
    assert.match(fromGoogle, /^area-g-/);
  });
});

describe("a held id survives the source changing under it", () => {
  test("THE REPORTED CASE: the pick still resolves", async () => {
    await listFrom(overpass);
    const held = areas.areaByName("Chhawla")!.id;   // what the dropdown stored

    await listFrom(google);                          // mirrors failed; Google answered
    const found = areas.areaById(held);
    assert.ok(found, "the held id must still resolve, or the pick looks lost");
    assert.equal(found.name, "Chhawla", "and it must resolve to the SAME area");
  });

  test("and the other way round, Google then Overpass", async () => {
    await listFrom(google);
    const held = areas.areaByName("Dwarka")!.id;
    await listFrom(overpass);
    assert.equal(areas.areaById(held)?.name, "Dwarka");
  });

  test("the healed area carries the CURRENT centroid, not the old one", async () => {
    /* Curation measures from it, so a stale point would be worse than a
       missing one. */
    await listFrom(overpass);
    const held = areas.areaByName("Chhawla")!.id;
    await listFrom(google);
    assert.equal(areas.areaById(held)?.centroid.lat, 28.561);
  });

  test("an id for an area that is genuinely gone still answers nothing", async () => {
    await listFrom(overpass);
    const held = areas.areaByName("Chhawla")!.id;
    await listFrom([{ osmId: 778, name: "Dwarka", lat: 28.59, lng: 77.04 }]);
    assert.equal(areas.areaById(held), undefined,
      "healing by name must never invent an area the city no longer has");
  });

  test("an id nobody has ever seen answers nothing", () => {
    assert.equal(areas.areaById("area-osm-does-not-exist"), undefined);
  });
});

/* THE COLD CASE. The healing above remembers, in process memory, what each
   id was minted for - so it dies with the process. After a restart an id
   stored before it, and absent from the list the new process fetched, has
   nothing left to resolve against.
 
   So the NAME is stored beside each of the three ids a person holds
   (PM 2026-12-20). A dead id then heals from the record itself, and the
   repaired id is written back so it only ever happens once. */
describe("the three stored area ids carry their name (cold heal)", () => {
  const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "lib");
  const TYPES = readFileSync(join(ROOT, "types.ts"), "utf8");
  const STORE = readFileSync(join(ROOT, "store.ts"), "utf8");
  const AREAS = readFileSync(join(ROOT, "areas.ts"), "utf8");

  test("each id has a name beside it on the record", () => {
    for (const f of ["searchAreaName", "homeAreaName", "anchorAreaName"]) {
      assert.match(TYPES, new RegExp(`${f}: string \\| null;`), `${f} must be stored`);
    }
  });

  test("the lookup takes both, and prefers the id", () => {
    assert.match(AREAS, /export function areaByIdOrName\(/);
    const fn = /export function areaByIdOrName\([\s\S]*?\n\}/.exec(AREAS)?.[0] ?? "";
    assert.ok(fn.indexOf("areaById(id)") < fn.indexOf("areaByName(name)"),
      "a live id is always right; the name is only for when it is not");
  });

  test("a repaired id is written back, so the heal happens once", () => {
    assert.match(STORE, /healArea/);
  });

  test("the name is stored whenever the id is", () => {
    /* Every writer of one writes the other, or the pair drifts apart and
       the heal resolves to the wrong neighbourhood. */
    const pairs = STORE.match(/me\.searchAreaName = /g) ?? [];
    assert.ok(pairs.length >= 3, `searchAreaName written at ${pairs.length} of 3 sites`);
    assert.match(STORE, /u\.homeAreaName = /);
    assert.match(STORE, /u\.anchorAreaName = /);
  });
});
