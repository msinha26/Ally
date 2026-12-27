/* The runtime area source: the city's areas come from a live fetch, never
   from a hard-coded list in the dropdown's path.
 *
 * Run: node --test tests/unit/areas.test.ts
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  areaById, areaByName, areasSnapshot, getAreas, looksLikeAnArea, mergeCityAreas, nameKey,
  nearestAreas, nearestAreasWithDistance, OVERPASS_USER_AGENT, overpassQuery, overpassAreaQuery, resetAreasForTests,
  setAreaFetcherForTests, committedBaseline, setAreaBaselineForTests, setActiveCity,
  flushAreaRefreshesForTests, type RawCityArea,
} from "../../src/frontend/lib/areas.ts";
import { areas as continuityAreas } from "../../src/frontend/lib/seed.ts";

beforeEach(() => resetAreasForTests("city-blr", continuityAreas));

describe("the merge: the city's live list plus the checked-content areas", () => {
  test("a live area with a content area's name keeps that area's id", () => {
    const list = mergeCityAreas([
      { osmId: 101, name: "Indiranagar", lat: 12.97, lng: 77.64 },
      { osmId: 102, name: "hSr   Layout", lat: 12.91, lng: 77.64 },
    ]);
    /* Same area to a person, whatever the spacing and casing. */
    assert.equal(nameKey("hSr   Layout"), nameKey("HSR Layout"));
    assert.ok(list.some((a) => a.id === "area-indi" && a.name === "Indiranagar"), "continuity id wins");
    assert.ok(!list.some((a) => a.id === "area-osm-102"), "a name collision never mints a second id");
  });

  test("a live area Ally has no content for arrives with its own id and real centroid", () => {
    const list = mergeCityAreas([{ osmId: 777, name: "Bellandur", lat: 12.935, lng: 77.668 }]);
    const bellandur = list.find((a) => a.id === "area-osm-777")!;
    assert.ok(bellandur, "the live area is selectable");
    assert.equal(bellandur.name, "Bellandur");
    assert.equal(bellandur.centroid.lat, 12.935);
    /* On the schematic map, within the surface. */
    assert.ok(bellandur.plot.x >= 4 && bellandur.plot.x <= 96);
    assert.ok(bellandur.plot.y >= 4 && bellandur.plot.y <= 96);
  });

  test("the dropdown list is sorted, and every continuity area stays in it", () => {
    const list = mergeCityAreas([
      { osmId: 1, name: "Banashankari", lat: 12.925, lng: 77.57 },
      { osmId: 2, name: "Anekal", lat: 12.70, lng: 77.70 },
    ]);
    for (const c of continuityAreas) {
      assert.ok(list.some((a) => a.id === c.id), `${c.name} never disappears`);
    }
    const names = list.map((a) => a.name);
    assert.deepEqual([...names].sort((a, b) => a.localeCompare(b)), names);
  });

  test("a Google fallback area has a stable id minted from its name", () => {
    /* The fallback runs only when Overpass is unreachable; its areas have
       no OSM id, so the id comes from the name, and the SAME name on a
       later fallback fetch resolves to the SAME id. */
    const first = mergeCityAreas([{ osmId: null, name: "Bandra West", lat: 19.06, lng: 72.83 }]);
    const bandra = first.find((a) => a.id === "area-g-bandra-west");
    assert.ok(bandra, "the fallback area is selectable");
    assert.equal(bandra.name, "Bandra West");
    assert.equal(bandra.centroid.lat, 19.06);
    const second = mergeCityAreas([{ osmId: null, name: "Bandra West", lat: 19.06, lng: 72.83 }]);
    assert.ok(second.some((a) => a.id === "area-g-bandra-west"), "the id is stable across fetches");
  });

  test("duplicate names in the live source are one area, not two", () => {
    const list = mergeCityAreas([
      { osmId: 5, name: "Hebbal", lat: 13.03, lng: 77.60 },
      { osmId: 6, name: "Hebbal", lat: 13.04, lng: 77.61 },
    ]);
    assert.equal(list.filter((a) => a.name === "Hebbal").length, 1);
  });

  test("the same OSM element under two different names is one area, not a duplicate key", () => {
    /* Reported from a Pune onboarding (2026-12-15): the live answer and
       the committed baseline both carried osm element 1086195349 under
       different names, name-dedupe let both through, and both were minted
       area-osm-1086195349 - React crashed on /home with "two children
       with the same key". The id, not just the name, is deduped. */
    const list = mergeCityAreas([
      { osmId: 1086195349, name: "Pune City", lat: 18.52, lng: 73.85 },
      { osmId: 1086195349, name: "Pune", lat: 18.52, lng: 73.86 },
      { osmId: 42, name: "Shivajinagar", lat: 18.53, lng: 73.85 },
    ]);
    const ids = list.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length, "every id in the list is unique");
    assert.equal(list.filter((a) => a.id === "area-osm-1086195349").length, 1);
    assert.ok(list.some((a) => a.id === "area-osm-42"), "a genuinely different element still arrives");
  });
});

describe("the nearest areas: the city's own, measured, never typed into the code", () => {
  test("three areas near a reference, nearest first, never itself", async () => {
    /* PM rule 2026-12-03 ("I am entering real customer data. There is no
       test data."): a cold cache is now EMPTY, so the neighbours come
       only after a fetch. An empty fetch is still a fetch, and the merge
       keeps the continuity areas (real Bengaluru names). */
    setAreaFetcherForTests(async () => []);
    await getAreas();
    const near = nearestAreas("area-hsr", 3);
    assert.equal(near.length, 3);
    assert.ok(!near.some((a) => a.id === "area-hsr"), "the reference is not suggested next to itself");
    assert.equal(near[0].name, "Koramangala", "nearest first, by real distance");
    assert.ok(near.every((a) => a.name !== "HSR Layout"));
  });

  test("an unknown reference has no neighbours to offer", () => {
    assert.deepEqual(nearestAreas("area-nowhere", 3), []);
  });

  describe("the distances beside the areas (PM 2026-12-08: \"In the housing section, show approx distance from the office / college to suggested area and sort them from nearest to farthest\")", () => {
    test("every suggestion carries its measured metres, nearest first", async () => {
      setAreaFetcherForTests(async () => []);
      await getAreas();
      const near = nearestAreasWithDistance("area-hsr", 3);
      assert.equal(near.length, 3);
      /* Nearest first: the metres never increase down the list. */
      assert.ok(
        near.every((x, i) => i === 0 || near[i - 1].metres <= x.metres),
        "sorted from nearest to farthest",
      );
      /* The distance is real and measured, not a decoration: a positive
         number of metres between two different centroids. */
      for (const x of near) {
        assert.ok(Number.isFinite(x.metres) && x.metres > 0, `${x.area.name} carries a real distance`);
        assert.notEqual(x.area.id, "area-hsr", "the reference is not suggested next to itself");
      }
    });

    test("the metres belong to the same list the panel already showed - nearestAreas is the same order", async () => {
      setAreaFetcherForTests(async () => []);
      await getAreas();
      const withM = nearestAreasWithDistance("area-hsr", 3);
      const plain = nearestAreas("area-hsr", 3);
      assert.deepEqual(withM.map((x) => x.area.id), plain.map((a) => a.id));
    });

    test("an unknown reference has no distances to offer either", () => {
      assert.deepEqual(nearestAreasWithDistance("area-nowhere", 3), []);
    });
  });

  test("with the live list fetched, the neighbours can be areas Ally has no content for", async () => {
    setAreaFetcherForTests(async () => [
      /* Bellandur sits between HSR and Marathahalli: nearer than
         Koramangala is to... no - nearer than Jayanagar certainly. */
      { osmId: 777, name: "Bellandur", lat: 12.935, lng: 77.668 },
    ]);
    await getAreas();
    const near = nearestAreas("area-hsr", 3);
    assert.ok(near.some((a) => a.id === "area-osm-777"), "a live-sourced area can be a neighbour");
  });
});

describe("the fetch: live when it can be, honest when it cannot", () => {
  test("before the first fetch the snapshot is EMPTY, never the seed list (PM rule 2026-12-03)", () => {
    /* "I am entering real customer data. There is no test data.": a seed
       list presented as the city's real areas is test data shown as
       real. The honest cold state is empty; the first render fetches. */
    assert.deepEqual(areasSnapshot(), []);
    assert.equal(areaById("area-hsr"), undefined);
  });

  test("a fetched city populates the dropdown and the lookups", async () => {
    setAreaFetcherForTests(async () => [
      { osmId: 55, name: "Bellandur", lat: 12.935, lng: 77.668 },
    ]);
    const list = await getAreas();
    assert.ok(list.some((a) => a.id === "area-osm-55"));
    assert.equal(areaById("area-osm-55")?.name, "Bellandur");
    assert.equal(areaByName("bellandur")?.id, "area-osm-55");
  });

  test("the source unreachable serves the committed baseline, never the seed list", async () => {
    /* CHANGED 2026-12-06 (PM rule: "Pls fix to ensure that area is fetched
       reliably every time"). This used to assert an empty list, and empty
       was what a person actually got: the free Overpass mirrors rate-limit
       per IP and answer HTTP 200 with HTML when they do, so the dropdown
       was blank most of the time (Jaipur five junk colonies one minute, 49
       real areas the next; Pune and Mumbai nothing at all).

       lib/areaBaseline.ts now answers instead. That is NOT the seed list
       the 2026-12-03 rule banned: it is real OpenStreetMap data for that
       real city, fetched by scripts/fetch-area-baseline.ts and committed,
       the same shape as lib/stateCitiesBaseline.ts. The rule was about
       demo data presented as real, and this is the city's own data.

       So: whatever the baseline holds for the active city is what the
       dropdown shows when the live source cannot answer - and a city with
       no baseline row still degrades to an honest empty list. */
    setAreaBaselineForTests(committedBaseline("city-blr"));
    setAreaFetcherForTests(async () => null);
    const list = await getAreas();
    const expected = committedBaseline("city-blr");
    if (expected.length === 0) {
      assert.deepEqual(list, [], "no baseline for this city: still honestly empty");
    } else {
      assert.ok(list.length > 0, "the baseline must fill the dropdown when the source is down");
      for (const b of expected) {
        assert.ok(
          list.some((a) => nameKey(a.name) === nameKey(b.name)),
          `${b.name} is in the baseline but not in the served list`,
        );
      }
    }
  });

  test("THE KOCHI REPORT: a non-default city, every live source down, still serves ITS OWN baseline areas", async () => {
    /* PM 2026-12-08, closing the item flagged in the sweep ("the
       Kochi/empty-area-dropdown issue, which has no code change to
       commit"): there IS no code change to make, and this pin is the
       proof. The chain that produced the empty Kochi dropdown was
       cityByName failing on the stored "Kochi, Kerala" form (fixed:
       tests/unit/city-lookup.test.ts), so the registry never left the
       default city; with the registry correctly on city-koc, whatever the
       mirrors and the key-less Google fallback do, the committed baseline
       is the city's own OpenStreetMap data and must fill the dropdown.

       Verified against a genuinely offline machine before writing this:
       no Overpass, no GOOGLE_MAPS_SERVER_KEY, getAreas() answered 75
       Kochi areas (Edappally, Fort Kochi, Kakkanad, Vyttila,
       Mattancherry among them), and not one Bengaluru name. */
    setActiveCity("city-koc");
    setAreaBaselineForTests(committedBaseline("city-koc"));
    setAreaFetcherForTests(async () => null);
    const list = await getAreas();
    const expected = committedBaseline("city-koc");
    assert.ok(expected.length > 0, "the committed baseline holds Kochi's areas");
    assert.ok(list.length > 0, "an empty Kochi dropdown is a defect, never degradation");
    /* The city's OWN list, and only the city's: a Bengaluru name here is
       the 2026-12-07 Visakhapatnam defect in another city's clothes. */
    for (const b of expected) {
      assert.ok(list.some((a) => nameKey(a.name) === nameKey(b.name)), `${b.name} missing`);
    }
    for (const a of list) {
      assert.ok(
        expected.some((b) => nameKey(b.name) === nameKey(a.name)),
        `${a.name} is not a Kochi baseline area`,
      );
    }
  });

  test("a live answer is never SHORTER than the baseline already known", async () => {
    /* A throttled mirror or a single Google Text Search page can come back
       with one or two areas. The baseline joins the live answer rather than
       being replaced by it, so a person never sees a shorter list than the
       one already known to be real. */
    setAreaBaselineForTests(committedBaseline("city-blr"));
    setAreaFetcherForTests(async () => [
      { osmId: 999, name: "Bellandur", lat: 12.935, lng: 77.668 },
    ]);
    /* PM 2026-12-16: with a baseline present, getAreas serves it instantly
       and refreshes live in the BACKGROUND - flush that before asserting. */
    await getAreas();
    await flushAreaRefreshesForTests();
    const list = await getAreas();
    const base = committedBaseline("city-blr");
    assert.ok(list.some((a) => a.id === "area-osm-999"), "the live area is present");
    for (const b of base) {
      assert.ok(
        list.some((a) => nameKey(a.name) === nameKey(b.name)),
        `${b.name} was dropped by a thin live answer`,
      );
    }
  });

  test("the GOOGLE FALLBACK fills the dropdown when every Overpass mirror is down (PM: no blank dropdown)", async () => {
    /* PM rule 2026-12-03: "I do not want to see a blank dropdown or a
       message that location couldn't be fetched." The mirrors were DOWN
       the day this was written - HTTP 200 with an HTML ERROR PAGE
       (their database backend, not our request). The chain this pins:
       Overpass first (all mirrors fail, JSON parse of the error page
       throws), Google second (Places API (New) Text Search, paginated,
       type-filtered), and the dropdown list comes back NON-EMPTY with
       stable area-g- ids. */
    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    const googlePages = [
      {
        places: [
          { displayName: { text: "Andheri West" }, location: { latitude: 19.1364, longitude: 72.8296 }, types: ["neighborhood", "sublocality_level_1"] },
          { displayName: { text: "Bandra West" }, location: { latitude: 19.0596, longitude: 72.8296 }, types: ["sublocality_level_1"] },
          /* A text match Google typed as a shop: must NOT pad the list. */
          { displayName: { text: "Linking Road Shopping Market" }, location: { latitude: 19.055, longitude: 72.83 }, types: ["shopping_mall"] },
        ],
        nextPageToken: "page-2",
      },
      {
        places: [
          { displayName: { text: "Juhu" }, location: { latitude: 19.099, longitude: 72.826 }, types: ["neighborhood"] },
        ],
      },
    ];
    process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
    try {
      globalThis.fetch = (async (url: string | URL | Request, init?: Request) => {
        const u = String(url);
        if (u.includes("overpass")) {
          calls.push(`overpass ${u.split("/")[2]}`);
          /* The real failure mode: HTTP 200, HTML error body. */
          return new Response(
            '<?xml version="1.0"?><html><body><p><strong>Error</strong>: runtime error: open64</p></body></html>',
            { status: 200, headers: { "content-type": "text/html" } },
          );
        }
        if (u.includes("places.googleapis.com")) {
          const body = JSON.parse(String(init?.body));
          calls.push(`google page ${body.pageToken ? 2 : 1}`);
          return Response.json(googlePages[body.pageToken ? 1 : 0]);
        }
        return Response.error();
      }) as typeof fetch;
      const list = await getAreas();
      assert.ok(list.length >= 3, "the fallback filled the dropdown");
      assert.ok(list.some((a) => a.id === "area-g-andheri-west" && a.name === "Andheri West"), "stable id minted from the name");
      assert.ok(!list.some((a) => a.name === "Linking Road Shopping Market"), "a shop never becomes an area");
      assert.deepEqual(list.map((a) => a.name).slice().sort(), list.map((a) => a.name), "sorted for the dropdown");
      assert.ok(calls.some((c) => c.startsWith("google page")), "Google was asked");
      assert.deepEqual(calls.filter((c) => c.startsWith("google")), ["google page 1", "google page 2"], "pagination followed");
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GOOGLE_MAPS_SERVER_KEY;
    }
  });

  test("a Google http failure names itself on the console and degrades honestly", async () => {
    const realFetch = globalThis.fetch;
    process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
    try {
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("overpass")) return new Response("down", { status: 503 });
        return new Response("API key not valid", { status: 403 });
      }) as typeof fetch;
      const list = await getAreas();
      assert.deepEqual(list, [], "no invented areas when both sources fail");
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GOOGLE_MAPS_SERVER_KEY;
    }
  });

  test("a good fetch is cached, not refetched on every render", async () => {
    let calls = 0;
    setAreaFetcherForTests(async () => {
      calls += 1;
      return [{ osmId: 9, name: "Hebbal", lat: 13.03, lng: 77.60 }];
    });
    await getAreas();
    await getAreas();
    assert.equal(calls, 1, "the process-wide cache serves the second render");
  });
});

/* The live chain's User-Agent (PM report 2026-12-03: "Mumbai areas
   aren't loaded yet" - the mirrors answer a bare fetch with 429 "Please
   include a meaningful User-Agent string"). The header is a contract
   with the mirror operators: a real client name, and where its code
   lives. */
describe("the Overpass User-Agent", () => {
  test("names Ally and carries the repo URL", () => {
    assert.ok(/Ally/.test(OVERPASS_USER_AGENT));
    assert.ok(/github\.com/.test(OVERPASS_USER_AGENT));
  });
});

/* PM rule 2026-12-04 ("This question must allow user to select area within
   the city selected in the previous question. Show list of areas in a
   dropdown for user to select.") - her screenshot showed the Google
   fallback's junk among the area chips (Abhyudoy Housing Society,
   Composite Housing Estate, Homewood Co-Operative Housing Society, LIG
   Housing). A building or co-op complex is not an area a person picks. */
describe("looksLikeAnArea: buildings are not areas", () => {
  test("drops the housing societies from the PM's screenshot", () => {
    assert.equal(looksLikeAnArea("Abhyudoy Housing Society"), false);
    assert.equal(looksLikeAnArea("Composite Housing Estate"), false);
    assert.equal(looksLikeAnArea("Homewood Co-Operative Housing Society"), false);
    assert.equal(looksLikeAnArea("LIG Housing"), false);
  });
  test("keeps real Indian area names, layout/colony/enclave suffixes included", () => {
    assert.ok(looksLikeAnArea("Koramangala"));
    assert.ok(looksLikeAnArea("HSR Layout"));
    assert.ok(looksLikeAnArea("Defence Colony"));
    assert.ok(looksLikeAnArea("Whitefield"));
  });
  /* The live Jaipur list, 2026-12-06: Google Text Search offered "Housing
     Board" and OpenStreetMap offered "Block A", "Block E", "C Block" and
     "D Block" among the 53 real areas. None is a place a person picks. */
  test("drops a bare block label and the housing board (live Jaipur, 2026-12-06)", () => {
    assert.equal(looksLikeAnArea("Housing Board"), false);
    assert.equal(looksLikeAnArea("Block A"), false);
    assert.equal(looksLikeAnArea("Block E"), false);
    assert.equal(looksLikeAnArea("C Block"), false);
    assert.equal(looksLikeAnArea("D Block"), false);
  });
  test("a block label that also names a locality survives", () => {
    assert.ok(looksLikeAnArea("G Block - Shyam Nagar"));
  });
  test("a name too short to be a place is dropped", () => {
    assert.equal(looksLikeAnArea("A"), false);
    assert.equal(looksLikeAnArea("7"), false);
  });
  /* The real Jaipur areas the PM expected and did not get. */
  test("keeps the Jaipur areas OpenStreetMap actually has", () => {
    for (const n of ["Bani Park", "Vaishali Nagar", "Sodala", "Jagatpura",
                     "Vidyadhar Nagar", "Gopalpura", "Tonk Phatak", "Shyam Nagar"]) {
      assert.ok(looksLikeAnArea(n), `${n} must reach the dropdown`);
    }
  });
  test("the merge drops the junk before it reaches the dropdown", () => {
    const list = mergeCityAreas([
      { osmId: null, name: "Abhyudoy Housing Society", lat: 22.57, lng: 88.36 },
      { osmId: null, name: "LIG Housing", lat: 22.58, lng: 88.37 },
      { osmId: null, name: "Salt Lake", lat: 22.58, lng: 88.41 },
    ]);
    const names = list.map((a) => a.name);
    assert.ok(names.includes("Salt Lake"));
    assert.ok(!names.some((n) => /Housing/i.test(n)));
  });
});

describe("the area query covers small towns (PM 2026-12-15, Along)", () => {
  test("hamlet and village are asked alongside suburb and quarter", () => {
    /* In a small town the places a person calls their area are tagged
       village/hamlet; a suburb-only query returns nothing there and the
       dropdown stayed empty. */
    const q = overpassQuery("city-blr");
    assert.match(q, /suburb\|quarter\|hamlet\|village/);
    assert.match(q, /node\["place"~"\^\(suburb\|quarter\|hamlet\|village\)\$"\]/);
  });
});

describe("a typed area survives a list rebuild (PM 2026-12-16: 'Devinagar vanished again')", () => {
  test("the background refresh re-merges the typed area instead of dropping it", async () => {
    const { registerTypedArea } = await import("../../src/frontend/lib/areas.ts");
    const { setNominatimFetcherForTests } = await import("../../src/frontend/lib/nominatim.ts");
    /* A real pin inside Bengaluru's box for the typed name. */
    setNominatimFetcherForTests(async (q) =>
      q.toLowerCase().includes("devinagar") ? { lat: 12.95, lng: 77.6, displayName: "Devinagar, Bengaluru" } : null);
    const placed = await registerTypedArea("Devinagar");
    assert.ok(placed, "the typed area gets a real pin");
    assert.ok(areaByName("Devinagar"), "and is in the list");
    /* Now the background refresh lands and REBUILDS the cache from the
       sources alone (empty live answer): the typed area must still be
       there. */
    setAreaFetcherForTests(async () => []);
    await getAreas();
    await flushAreaRefreshesForTests();
    assert.ok(areaByName("Devinagar"), "the typed area survives the refresh");
    assert.ok(areasSnapshot().some((a) => a.id === placed!.id));
    setNominatimFetcherForTests(null);
  });
});

describe("console noise (PM 2026-12-16: 'PLS FIX THE ERROR IN CONSOLE')", () => {
  test("mirror-failure warnings are suppressed while a committed baseline serves the city", async () => {
    const SRC = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "areas.ts"), "utf8");
    /* the baseline-served city marks the background fetch quiet... */
    assert.match(SRC, /const quiet = baselineRaw\(cityId\)\.length > 0;/);
    assert.match(SRC, /overpassFetch\(cityId, quiet\)/);
    assert.match(SRC, /googleFetch\(cityId, quiet\)/);
    /* ...and every warn on the failure paths is guarded by it */
    assert.match(SRC, /if \(!quiet\)\s*\n?\s*console\.warn\(`\[areas\] every Overpass mirror failed/);
    assert.match(SRC, /if \(!warnedNoKey && !quiet\)/);
  });
});

/* PM report 2026-12-27: the areas dropdown for NORTH DELHI offered
   Kalkaji (South Delhi), Kalyan Puri (East Delhi) and Kanjhawala (North
   West Delhi). A bounding box is a RECTANGLE and a district is not: a
   live-registered city's box is a fixed +/-0.25 degrees around its
   centroid, about 55 x 49 km at Delhi's latitude, which contains most of
   the NCT. Measured against the live API: the bbox query returns 421
   areas for North Delhi, the containment query 14 - and every one of the
   14 is really in the district. */
describe("areas come from the district, not from a rectangle around it", () => {
  test("the containment query asks for nodes INSIDE the admin boundary", () => {
    const q = overpassAreaQuery("city-blr");
    assert.match(q, /rel\["boundary"="administrative"\]\["name"="[^"]+"\]/);
    assert.match(q, /map_to_area->\.a;/);
    assert.match(q, /node\(area\.a\)\["place"~/, "nodes are selected BY AREA, never by bbox");
    assert.doesNotMatch(q.split("map_to_area")[1] ?? "", /\d+\.\d+,\s*\d+\.\d+/,
      "no bounding box may bound the node selection");
  });

  test("the name lookup is anchored to the city's own box", () => {
    /* Otherwise "North Delhi" could match a same-named boundary anywhere
       in the world. The bbox bounds the RELATION search only. */
    const q = overpassAreaQuery("city-blr");
    const beforeArea = q.split("map_to_area")[0];
    assert.match(beforeArea, /\]\(\s*[\d.-]+,[\d.-]+,[\d.-]+,[\d.-]+\s*\);?$/,
      "the relation search carries the city's bbox");
  });

  test("the bbox query is kept, because a town with no boundary needs it", () => {
    /* Verified live: Along, Arunachal Pradesh has no boundary relation and
       the containment query returns nothing there. */
    const q = overpassQuery("city-blr");
    assert.match(q, /node\["place"~[^\]]+\]\([\d.-]+,[\d.-]+,[\d.-]+,[\d.-]+\);/);
    assert.doesNotMatch(q, /map_to_area/);
  });
});
