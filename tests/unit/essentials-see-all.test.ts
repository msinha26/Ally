/* PM 2026-12-21, twice: "No. see all shows all essentials. by default show
   5 essentials", then "Essentials must show 5 recommendations by default but
   when the user clicks show all, all the essentials must be displayed. Show
   all must be positioned as it is displayed in the attachment."

   Two halves, and the first one was the reason the second had to be asked:
   the rail only ever HELD five, because every list was cut at CURATION_SIZE,
   so "See all" had nothing to reveal and never appeared. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CURATION_SIZE, ESSENTIALS_POOL, ESSENTIALS_SHOWN } from "../../src/frontend/lib/home-rails.ts";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");
const PAGE = read("app/(app)/home/page.tsx");
const STORE = read("lib/store.ts");
const SHOWMORE = read("components/ShowMore.tsx");

describe("five are shown, the rest are behind See all", () => {
  test("the pool is deeper than the five on screen", () => {
    assert.equal(ESSENTIALS_SHOWN, 5);
    assert.ok(ESSENTIALS_POOL > ESSENTIALS_SHOWN, `${ESSENTIALS_POOL} > ${ESSENTIALS_SHOWN}`);
  });

  test("ONLY the essentials rail asks for it - For You still curates five", () => {
    assert.equal(CURATION_SIZE, 5);
    assert.equal((STORE.match(/buildPicksAsync\(req, 11 \* 60, ESSENTIALS_POOL\)/g) ?? []).length, 2,
      "the essentials build and its widened retry, and nothing else");
    assert.match(STORE, /size: number = CURATION_SIZE/, "every other caller gets the five");
  });

  test("the first five are still the model's own top five", () => {
    /* The pool only appends BEHIND what the model named, so nothing about
       the default screen changes - and a household need still takes the
       fifth slot, the last one visible before "See all". */
    assert.match(STORE, /const pool = size > inModelOrder\.length/);
    assert.match(STORE, /\[\.\.\.inModelOrder, \.\.\.\[\.\.\.scored\]/);
    assert.match(STORE, /top\.slice\(0, CURATION_SIZE - 1\), best, \.\.\.top\.slice\(CURATION_SIZE\)/);
  });

  test("the page shows ESSENTIALS_SHOWN first and dedupes only the tail", () => {
    assert.match(PAGE, /basics\.slice\(0, ESSENTIALS_SHOWN\)/);
    assert.match(PAGE, /basics\.slice\(ESSENTIALS_SHOWN\)\.filter\(\(pk\) => !onForYou\.has/);
  });
});

describe("where See all sits", () => {
  test("it is on the heading row, not under the list", () => {
    assert.match(SHOWMORE, /heading\?: React\.ReactNode;/);
    assert.match(SHOWMORE, /<div className="row" style=\{\{ alignItems: "baseline", gap: 8 \}\}>\s*\{heading\}\s*\{button\}/);
    assert.match(PAGE, /<ShowMore initial=\{ESSENTIALS_SHOWN\} label="essentials" heading=\{essentialsHeading\}>/);
  });

  test("it reads 'See all' collapsed and 'See less' expanded - two words, as in the attachment", () => {
    assert.match(SHOWMORE, /\{all \? "See less" : "See all"\}/, "the CTA flips label with the state");
    assert.ok(!/See all \{label\} \(\{left\} more\)/.test(SHOWMORE), "no count in the label any more");
    assert.match(SHOWMORE, /aria-label=\{all \? `See less \$\{label\}` : `See all \$\{label\}`\}/,
      "the screen reader hears which list and which direction");
  });

  test("it is right-aligned and TOGGLES at the same spot - See less folds back to the default five", () => {
    assert.match(read("app/globals.css"), /\.hm-seeall \{\s*\n?\s*margin-left: auto/);
    assert.match(SHOWMORE, /const button = items\.length > initial \?/, "the CTA exists whenever there is more than the default");
    assert.match(SHOWMORE, /onClick=\{\(\) => setAll\(\(v\) => !v\)\}/, "one tap toggles, See all -> See less -> See all");
    assert.match(SHOWMORE, /const visible = all \? items : items\.slice\(0, initial\);/, "expanded shows all, collapsed shows the default initial again");
  });

  test("the empty state still renders the heading on its own", () => {
    assert.match(PAGE, /\{basics\.length === 0 \? \(/);
    assert.match(PAGE, /\{essentialsHeading\}/);
  });
});
