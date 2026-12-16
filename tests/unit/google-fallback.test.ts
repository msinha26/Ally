import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* PM rule 2026-12-04, verbatim: "i already said to use google API in
   case these free API fail". The fallback chains (Overpass, then
   Wikidata, then Google, for a state's cities; Overpass, then Google,
   for a city's areas) are the PM's own instruction and live in
   lib/stateCities.ts and lib/areas.ts. This pin reads their source -
   the same technique as the clarify wiring pin - so the chain order and
   the one-line missing-key warning cannot silently regress. */

const LIB = resolve(import.meta.dirname, "..", "..", "src", "frontend", "lib");

test("a state's cities degrade Overpass -> Wikidata -> Google (the PM's own order)", () => {
  const src = readFileSync(resolve(LIB, "stateCities.ts"), "utf8");
  const osm = src.indexOf("const osm = await overpassFetch(state);");
  const wiki = src.indexOf("const wiki = await wikidataFetch(state);");
  const google = src.indexOf("return googleFetch(state);");
  if (osm === -1 || wiki === -1 || google === -1)
    throw new Error("fetchStateCities no longer shows the three-source chain");
  if (!(osm < wiki && wiki < google))
    throw new Error("the chain is out of order - Google must answer only after the free sources fail");
});

test("a city's areas degrade Overpass -> Google, and Google needs GOOGLE_MAPS_SERVER_KEY", () => {
  const src = readFileSync(resolve(LIB, "areas.ts"), "utf8");
  /* The city travels as an argument since 2026-12-14 (the Uri defect). */
  const overpass = src.indexOf("const osm = await overpassFetch(cityId, quiet);");
  const google = src.indexOf("return googleFetch(cityId, quiet);");
  if (overpass === -1 || google === -1)
    throw new Error("the areas fetch no longer shows the Overpass-then-Google chain");
  if (!(overpass < google))
    throw new Error("Google must answer only after every Overpass mirror fails");
  if (!src.includes("process.env.GOOGLE_MAPS_SERVER_KEY"))
    throw new Error("the areas Google fallback no longer reads GOOGLE_MAPS_SERVER_KEY");
});

test("a skipped Google fallback is never silent - the dev log must say the key is missing", () => {
  for (const [file, tag] of [
    ["stateCities.ts", "[state-cities] Google fallback skipped"],
    ["areas.ts", "[areas] Google fallback skipped"],
  ] as const) {
    const src = readFileSync(resolve(LIB, file), "utf8");
    if (!src.includes(tag))
      throw new Error(`${file}: the missing-key warning is gone; a skipped fallback would look like a Google outage`);
    if (!src.includes("warnedNoKey"))
      throw new Error(`${file}: the warning is not once-per-process (warnedNoKey flag missing)`);
  }
});
