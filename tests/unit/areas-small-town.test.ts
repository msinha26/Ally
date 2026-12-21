/* PM report 2026-12-21, with the screenshot: "What areas in Basar are
   you planning to stay at?", marked Mandatory, above a list reading
   "No areas found for Basar yet" and one option, "Not sure yet".

     "Troubleshoot and fix the why the area is not fetched."

   Basar is a town in Arunachal Pradesh. Measured against the live APIs:

   1. EVERY OVERPASS MIRROR FAILED - timeouts, throttling, and one host,
      overpass.nchc.org.tw, with NO DNS RECORD AT ALL. The mirrors are
      tried in two passes, so a dead host burned two of the eight
      attempts and several seconds on every single fetch, for nothing.

   2. AND THE GOOGLE FALLBACK FOUND NOTHING EITHER, which is the half
      that was deterministic. Its two phrasings ask for "residential
      areas and neighbourhoods" and "neighbourhoods and localities".
      For Basar the first returned a government office and a circuit
      house, and the second returned the town itself, twice. The filter
      correctly kept none of them.

      A SMALL TOWN IS DIVIDED INTO VILLAGES, not neighbourhoods. Asked
      for villages, the same API returned twenty results, five typed
      `locality` with names of their own - Pading, Kakki, Nyigam, Loglu,
      Gori - and the dropdown went from 0 areas to 21.

   Run: node --test tests/unit/areas-small-town.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const AREAS = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "areas.ts"), "utf8");

describe("the Overpass mirror list holds only hosts that exist", () => {
  test("the dead one is gone", () => {
    assert.ok(!AREAS.includes("overpass.nchc.org.tw/api/interpreter"),
      "no DNS record - it failed twice per fetch, every fetch");
  });

  test("and it was replaced, not merely deleted", () => {
    assert.match(AREAS, /"https:\/\/overpass\.kumi\.systems\/api\/interpreter"/,
      "the mirror lib/stateCities.ts already uses");
    const list = /const OVERPASS[_A-Z]*\s*(?::[^=]+)?=\s*\[([\s\S]*?)\]/.exec(AREAS)?.[1] ?? "";
    assert.ok((list.match(/https:/g) ?? []).length >= 4,
      "four mirrors, so one being down is not an outage");
  });
});

describe("a town too small for neighbourhoods is asked about its villages", () => {
  const queries = /const queries = \[([\s\S]*?)\n  \];/.exec(AREAS)?.[1] ?? "";

  test("the village phrasing exists, and names the state", () => {
    assert.match(queries, /`villages near \$\{city\.name\}\$\{city\.state \? ` \$\{city\.state\}` : ""\}`/,
      "\"Basar\" alone is a town in Arunachal Pradesh and another in Telangana");
  });

  test("it is THIRD - a city with real neighbourhoods never reaches it", () => {
    const i = queries.indexOf("residential areas and neighbourhoods");
    const j = queries.indexOf("neighbourhoods and localities");
    const k = queries.indexOf("villages near");
    assert.ok(i > -1 && j > i && k > j, "the order decides the cost for every normal city");
    assert.match(AREAS, /if \(out\.length > 0\) break;/,
      "a later phrasing runs only when the earlier ones kept nothing");
  });

  test("the measurement is written where the next person will read it", () => {
    assert.match(AREAS, /A SMALL TOWN IS DIVIDED INTO VILLAGES, not neighbourhoods/);
    assert.match(AREAS, /Pading, Kakki, Nyigam,\s*\n?\s*Loglu, Gori/);
  });
});

describe("the type filter is unchanged - the fix widened the QUESTION, not the net", () => {
  test("only area kinds are accepted, so a guesthouse never pads the dropdown", () => {
    const types = /const GOOGLE_AREA_TYPES = new Set\(\[([\s\S]*?)\]\)/.exec(AREAS)?.[1] ?? "";
    for (const t of ["neighborhood", "locality", "sublocality"])
      assert.ok(types.includes(`"${t}"`), `${t} must stay accepted`);
    for (const t of ["lodging", "establishment", "point_of_interest", "event_venue",
                     "association_or_organization", "tourist_attraction"])
      assert.ok(!types.includes(`"${t}"`),
        `${t} must NOT be accepted - the village search returns plenty of them`);
  });

  test("and the city itself is still never offered as one of its own areas", () => {
    assert.match(AREAS, /if \(nameKey\(name\) === nameKey\(city\.name\)\) continue;/);
  });
});
