/* The KYC (Verify your ID) screen keeps the app's own typography: body
   text is --font-body and headings ride --font-head via .h1/.h2. The
   reference design's display font (a webfont) is deliberately NOT
   adopted anywhere on this screen. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const PAGE = readFileSync(join(F, "app", "verify", "page.tsx"), "utf8");
const UPLOAD = readFileSync(join(F, "app", "verify", "IdUpload.tsx"), "utf8");
const CSS = readFileSync(join(F, "app", "globals.css"), "utf8");

describe("the KYC screen's font is the app's font", () => {
  test("the screen root pins the app body font", () => {
    assert.match(PAGE, /fontFamily: "var\(--font-body\)"/,
      "the verify screen sets --font-body explicitly, so scoped CSS cannot drift it");
  });

  test("headings use the app heading font through the shared classes", () => {
    assert.match(CSS, /--font-body: /);
    assert.match(CSS, /--font-head: /);
    assert.match(CSS, /\.h1[\s\S]{0,120}font-family: var\(--font-head\)/);
    assert.match(PAGE, /className="h1"/);
  });

  test("no webfont from the reference design is referenced on the KYC screen", () => {
    for (const src of [PAGE, UPLOAD]) {
      assert.ok(!/Instrument\s*Serif|fonts\.googleapis|fonts\.gstatic|@import/i.test(src),
        "the KYC screen loads no foreign webfont");
    }
    assert.ok(!/Instrument\s*Serif/i.test(UPLOAD));
  });

  test("the upload control inherits the app font", () => {
    assert.match(UPLOAD, /font: "inherit"/);
  });
});
