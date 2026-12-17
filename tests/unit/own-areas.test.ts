import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/* PM 2026-12-14, two bugs on "What areas in {city} are you planning to
   stay at?":

   1. "When user adds an area, it gets displayed in the multi select box
      but when user selects 'Not sure yet', the added area vanishes from
      the multi select box."
   2. "when user enters 2 areas by typing and clicking add, both the
      areas get displayed in the same row whereas only 1 area per row
      must be displayed. User can select the area he added himself and
      it will get saved in the system at backend."

   The screen's own rules are reimplemented here so the BEHAVIOUR is
   pinned, not the wiring. */

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8",
);

/** What Add does to the two lists, exactly as the screen does it. */
function add(typedText: string, own: string[], picked: string[]) {
  const typed = typedText.split(",").map((x) => x.trim()).filter(Boolean);
  return {
    own: [...new Set([...own, ...typed])],
    picked: [...new Set([...picked.filter((x) => x !== "Not sure yet"), ...typed])].slice(0, 5),
  };
}

/** What the dropdown offers as "your own". */
const offered = (own: string[], picked: string[], cityAreas: string[]) =>
  [...new Set([...own, ...picked])]
    .filter((v) => v && v !== "Not sure yet" && !cityAreas.includes(v));

/** Choosing "Not sure yet" - it is the whole answer or nothing. */
function choose(next: string[]) {
  if (!next.includes("Not sure yet")) return next;
  const reals = next.filter((v) => v !== "Not sure yet");
  return reals.length > 0 ? reals : ["Not sure yet"];
}

test("BUG 2: two typed areas are two rows, not one", () => {
  const { own, picked } = add("Tenning, Athibung", [], []);
  assert.deepEqual(own, ["Tenning", "Athibung"], "a comma separates areas");
  assert.deepEqual(picked, ["Tenning", "Athibung"]);
  assert.equal(offered(own, picked, []).length, 2, "two options, one per row");
});

test("one typed area is still one row", () => {
  const { own } = add("Jalukie", [], []);
  assert.deepEqual(own, ["Jalukie"]);
});

test("stray commas and spaces do not make empty rows", () => {
  const { own } = add("  Jalukie ,, Tenning ,  ", [], []);
  assert.deepEqual(own, ["Jalukie", "Tenning"]);
});

test("BUG 1: choosing 'Not sure yet' does not delete an area they typed", () => {
  const cityAreas: string[] = [];
  let { own, picked } = add("Jalukie", [], []);
  assert.deepEqual(offered(own, picked, cityAreas), ["Jalukie"]);

  /* A plain click in a multi-select REPLACES the selection, so the
     browser hands back "Not sure yet" on its own - and the rule below
     keeps it on its own, because it never rides alongside a real area.
     Either way the selection no longer holds Jalukie, and that must not
     take the OPTION with it. */
  picked = choose(["Not sure yet"]);
  assert.deepEqual(picked, ["Not sure yet"], "the selection is just that");
  assert.deepEqual(offered(own, picked, cityAreas), ["Jalukie"],
    "the area they typed must still be on the list to pick again");
});

test("ctrl-clicking it alongside a real area drops it, not the area", () => {
  const { own, picked } = add("Jalukie", [], []);
  const after = choose([...picked, "Not sure yet"]);
  assert.deepEqual(after, ["Jalukie"], "a real area wins over 'Not sure yet'");
  assert.ok(offered(own, after, []).includes("Jalukie"));
});

test("and they can pick it again afterwards", () => {
  const { own } = add("Jalukie", [], []);
  const picked = choose(["Jalukie"]);
  assert.deepEqual(picked, ["Jalukie"], "picking a real area drops 'Not sure yet'");
  assert.ok(offered(own, picked, []).includes("Jalukie"));
});

test("a typed area that the city's own list already holds is not duplicated", () => {
  const { own, picked } = add("Jalukie", [], []);
  assert.deepEqual(offered(own, picked, ["Jalukie"]), [],
    "it is already an option above; two identical rows would be the bug");
});

test("the five-area cap still holds", () => {
  const { picked } = add("A1, B2, C3, D4, E5, F6, G7", [], []);
  assert.equal(picked.length, 5);
});

test("the screen keeps typed areas APART from the selection", () => {
  const bare = PAGE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.match(bare, /const \[ownAreas, setOwnAreas\] = useState<string\[\]>\(\[\]\)/);
  assert.match(bare, /\[\.\.\.new Set\(\[\.\.\.ownAreas, \.\.\.multiNow\]\)\]/,
    "the options must come from what was typed, not only from what is selected");
  assert.ok(!/\{multiNow\s*\n\s*\.filter\(\(v\) => v && v !== "Not sure yet"/.test(bare),
    "rendering the options from the selection alone is the bug");
  assert.match(bare, /const typed = v\.split\(","\)/, "a comma separates areas");
});

test("leaving the question clears the typed areas with the selection", () => {
  const bare = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");
  const resets = (bare.match(/setMulti\(\[\]\);/g) ?? []).length;
  const owns = (bare.match(/setOwnAreas\(\[\]\);/g) ?? []).length;
  assert.equal(owns, resets, "every place that clears the picks clears the typed areas too");
});
