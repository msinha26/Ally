/* PM 2026-12-20, the housing corner's area list:
 
   "if the user had specified his preferred area in onboarding -> show
   those 1st in the ascending order of distance from the specified office
   / college address. After showing the preferred location ... show the
   rest of the places under the label (Also explore..) within the same
   section in ascending order of distance. Pagination (1 > 2 > 3 > 4..)
   should be incorporated once there are more than 10 areas to display."
 
   The two lists used to be merged - `[...chosen, ...suggestions]` sorted
   purely by distance - so the five areas someone had actually picked in
   onboarding sat scattered among forty they had never mentioned, and all
   forty-odd rendered at once. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "home");
const LIST = readFileSync(join(root, "HousingAreas.tsx"), "utf8");
const PAGE = readFileSync(join(root, "page.tsx"), "utf8");
/* Comments explain what the code no longer does and name the labels, so
   anything about ORDER or ABSENCE has to read the code alone. */
const strip = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const LIST_CODE = strip(LIST);
const PAGE_CODE = strip(PAGE);

describe("the areas the person chose come first, as a group", () => {
  test("the page no longer merges the two lists", () => {
    assert.ok(!/\[\.\.\.chosen, \.\.\.suggestions\]/.test(PAGE_CODE),
      "merging them is what scattered the person's own answer");
    assert.match(PAGE, /const chosenRows = chosen\.map/);
    assert.match(PAGE, /const exploreRows = suggestions\.map/);
    assert.match(PAGE, /<HousingAreas\s+chosen=\{chosenRows\}\s+explore=\{exploreRows\}/);
  });

  test("both groups keep their nearest-first order (PM 2026-12-08)", () => {
    /* chosen and suggestions are each sorted by distance where they are
       built; nothing re-sorts or interleaves them afterwards. */
    assert.match(PAGE, /\.sort\(\(x, y\) => \(x\.metres \?\? Infinity\) - \(y\.metres \?\? Infinity\)\)/,
      "the chosen areas, nearest first");
    assert.match(PAGE, /\.sort\(\(x, y\) => x\.metres - y\.metres\)/,
      "the rest, nearest first");
  });

  test("the chosen group is rendered before the rest, under its own label", () => {
    assert.ok(LIST_CODE.indexOf("The areas you chose") < LIST_CODE.indexOf("Also explore"),
      "their own answer is what they came for");
    assert.match(LIST, /The area you chose/, "and reads right when there is only one");
  });

  test("the rest sit under 'Also explore', in the same section", () => {
    assert.match(LIST, /Also explore/);
  });
});

describe("the long tail paginates", () => {
  test("five to a page", () => {
    /* Read from the source: node's type stripping does not take JSX, so a
       .tsx module cannot be imported here. PM: the "Also explore" tail
       paginates after 5 rows; the chosen areas never paginate. */
    assert.match(LIST, /export const AREAS_PAGE = 5;/);
  });

  test("the pager is the same control the other lists use", () => {
    assert.match(LIST, /className="pager"/);
    assert.match(LIST, /aria-label="Previous page"/);
    assert.match(LIST, /aria-label="Next page"/);
    assert.match(LIST, /aria-label=\{`Page \$\{n\}`\}/);
    assert.match(LIST, /aria-current=\{n === current \? "page" : undefined\}/);
  });

  test("it only appears when there is more than one page", () => {
    assert.match(LIST, /\{totalPages > 1 && \(/);
  });

  test("the page is clamped against a list that shrinks under it", () => {
    assert.match(LIST, /const totalPages = Math\.max\(1, Math\.ceil\(explore\.length \/ AREAS_PAGE\)\)/);
    assert.match(LIST, /const current = Math\.min\(page, totalPages\)/);
  });

  test("a new list starts at page one", () => {
    assert.match(LIST, /useEffect\(\(\) => \{ setPage\(1\); \}, \[explore\.length\]\)/);
  });

  test("the pager sits on the tail ONLY - a chosen area is never a page-turn away", () => {
    const chosenBlock = /\{chosen\.length > 0 && \([\s\S]*?\n        <\/>\n      \)\}/.exec(LIST)?.[0] ?? "";
    assert.ok(chosenBlock, "the chosen block must be findable");
    assert.ok(!/pager|setPage/.test(chosenBlock),
      "the areas they picked are the answer; they must always be on screen");
    assert.match(LIST, /visible\.map\(\(r\) => <Row/, "only the tail is sliced");
  });
});

describe("what each row still carries", () => {
  test("the distance, and the per-area ask-locals link", () => {
    assert.match(LIST, /≈ \{approxKm\(row\.metres\)\}/);
    assert.match(LIST, /\/ask\?mode=housing&area=\$\{row\.id\}/);
  });

  test("an area with no record still shows, without a distance or a link", () => {
    /* A thin city list or a geocoder outage must not hide an area the
       person chose in onboarding. */
    assert.match(LIST, /row\.id \? `\/ask\?mode=housing&area=\$\{row\.id\}` : "\/ask\?mode=housing"/);
    assert.match(LIST, /\{row\.metres !== null && \(/);
  });

  test("the beyond-10km note is still subtext under the name", () => {
    assert.match(LIST, /further than the \{preferredKm\} km you wanted/);
  });
});

describe("PM 2026-12-23: the housing card's pager", () => {
  const CSS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "globals.css"), "utf8");
  const PROFILE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "profile", "LearningsList.tsx"), "utf8");

  test("stays inside its container - the shared .pager rule wraps and caps at 100%", () => {
    assert.match(CSS, /\.pager\s*\{[^}]*flex-wrap:\s*wrap[^}]*max-width:\s*100%[^}]*\}/s,
      "a many-page pager must wrap inside the housing card, not extend past it");
  });

  test("is the SAME control the Profile section uses", () => {
    for (const frag of ['className="pager"', 'aria-label="Previous page"', 'aria-label="Next page"',
                        'aria-current={n === current ? "page" : undefined}', 'className="chip"']) {
      assert.ok(LIST.includes(frag) && PROFILE.includes(frag), `pager fragment missing somewhere: ${frag}`);
    }
  });

  test("distances fall back to the office/college address AREA when no anchor id resolved", () => {
    assert.match(PAGE_CODE, /anchorText/);
    assert.match(PAGE_CODE, /areas\.areaByName\(anchorText\)/);
    assert.match(PAGE_CODE, /anchorText\.toLowerCase\(\)\.includes\(a\.name\.toLowerCase\(\)\)/);
    assert.match(PAGE_CODE, /: anchorFromText;/);
  });
});
