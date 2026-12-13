/* End-to-end regression, 2026-12-13. PM: "DO END TO END REGRESSION OF THE
   CODE TO ENSURE ALL FEATURES ARE WORKING, NO BUGS, AND NO BENGALURU
   DEFAULTS, AND THAT APIS return values".

   Three defects surfaced, all of them about a person who did not move to
   Bengaluru, and all of them invisible to someone testing in Bengaluru. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as cities from "../../src/frontend/lib/cities.ts";
import { buildParagraphs, buildPublic } from "../../src/frontend/lib/profileText.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(F, p), "utf8");

describe("no profile invents a city the person never gave", () => {
  const nameless = { name: "Tanu", is_new: "Yes, I'm new here", arrived_on: "Not arrived yet" } as never;

  test("the private summary says what it does not know", () => {
    const para = buildParagraphs(nameless).join(" ");
    assert.ok(!/Bengaluru/.test(para), `it invented a city: ${para}`);
    assert.match(para, /your new city/);
  });

  test("the public summary, which STRANGERS read, invents nothing either", () => {
    const pub = buildPublic(nameless);
    assert.ok(!/Bengaluru/.test(pub), `told other people something she never said: ${pub}`);
  });

  test("a city she DID give is used, whatever it is", () => {
    const para = buildParagraphs({ ...(nameless as object), city: "Mamit" } as never).join(" ");
    assert.match(para, /moving to Mamit/);
  });
});

describe("a live-registered city survives a restart", () => {
  test("the store keeps them, so the snapshot carries them", () => {
    const s = read("lib/store.ts");
    assert.match(s, /liveCities: cities\.CityInfo\[\];/, "the state has a field for them");
    assert.match(s, /db\(\)\.liveCities\.push\(c\)/, "and establishCity records one");
  });

  test("and they are put BACK into the registry on boot", () => {
    const s = read("lib/store.ts");
    const at = s.indexOf("for (const c of g.__allyState.liveCities");
    assert.ok(at > 0, "the rehydration must exist");
    assert.ok(at < s.indexOf("startDevStateSnapshots(() =>"),
      "before anything reads a city - a snapshot that knows Kohima while the "
      + "registry does not is the same 'no city' as never having named one");
  });

  test("a registered live city is findable by id, as the screens look it up", () => {
    const c = cities.registerLiveCity({ name: "Kohima", state: "Nagaland", lat: 25.67, lng: 94.11 });
    assert.ok(cities.cityById(c.id), "cityById must cover live cities");
    assert.equal(cities.cityById(c.id)!.name, "Kohima");
  });
});

describe("the screens name the city, whatever registry it came from", () => {
  for (const page of ["app/(app)/home/page.tsx", "app/(app)/reports/page.tsx"]) {
    test(`${page} looks it up through the registry, not the seed list`, () => {
      const s = read(page);
      assert.ok(!/seedCities/.test(s),
        "the seed array cannot hold a live city, so Kohima read as 'your city'");
      assert.match(s, /cityById\(/);
    });
  }
});

describe("no Bengaluru default survives in production code", () => {
  test("nothing falls back to the name", () => {
    for (const p of ["lib/profileText.ts", "lib/store.ts", "app/(app)/home/page.tsx"]) {
      const code = read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      assert.ok(!/\|\| "Bengaluru"|\?\? "Bengaluru"/.test(code), `${p} still defaults to Bengaluru`);
    }
  });

  test("and the registry serves nothing rather than someone else's areas", async () => {
    const areas = await import("../../src/frontend/lib/areas.ts");
    store.resetStore();
    areas.setActiveCity("");
    assert.equal(areas.activeCityIsKnown(), false);
    assert.deepEqual(areas.areasSnapshot(), []);
  });
});
