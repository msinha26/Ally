/* PM 2026-12-21: "Ensure that the 'Curated for you' container and the
   container at its right must start from the same vertical height" and
   "the chatbot assistant should be positioned at the bottom center of the
   home screen in floating manner". */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");
const HOME = read("app/(app)/home/page.tsx");
const CSS = read("app/globals.css");

describe("the two Home columns start at the same height", () => {
  test("the right column opens with the same heading row, empty and hidden", () => {
    const aside = HOME.slice(HOME.indexOf('<aside className="col">'));
    const head = aside.slice(0, aside.indexOf("</div>"));
    assert.match(head, /<div className="row" aria-hidden="true">/);
    assert.match(head, /<span className="h2" style=\{\{ fontSize: 19 \}\}>&nbsp;<\/span>/);
  });

  test("it matches the LEFT heading's own size, not a pixel figure", () => {
    /* PM 2026-12-28 renamed it to "Picked for you". The point of this test
       is the SIZE - the right column aligns to this heading rather than to
       a hard-coded offset - so the wording is not what is pinned. */
    assert.match(HOME, /<h2 id="curated-heading" className="h2" style=\{\{ fontSize: 19 \}\}>[^<]+<\/h2>/);
    const aside = HOME.slice(HOME.indexOf('<aside className="col">'));
    assert.ok(!/marginTop: \d+/.test(aside.slice(0, 900)), "no hard-coded offset");
  });

  test("the grid still tops both columns out together", () => {
    assert.match(CSS, /\.cols\s+\{[^}]*align-items: start/);
  });
});

describe("the assistant floats at the bottom CENTRE", () => {
  test("centred at every width", () => {
    const dock = CSS.slice(CSS.indexOf(".hm-dock {"), CSS.indexOf(".hm-dock {") + 220);
    assert.match(dock, /position: fixed/);
    assert.match(dock, /left: 50%/);
    assert.match(dock, /transform: translateX\(-50%\)/);
  });

  test("the wide-screen rule no longer pushes it to the right edge", () => {
    const wide = CSS.slice(CSS.indexOf("@media (min-width: 900px) {\n  .hm-dock"));
    const rule = wide.slice(0, wide.indexOf("}", wide.indexOf(".hm-dock")));
    assert.ok(!/right:/.test(rule), "no right offset");
    assert.ok(!/left: auto/.test(rule), "the centring is not undone");
    assert.ok(!/transform: none/.test(rule), "the centring transform is not undone");
  });

  test("the page still carries the bottom padding so no card hides under it", () => {
    assert.match(CSS, /\.hm \{ padding-bottom: 96px; \}/);
  });
});
