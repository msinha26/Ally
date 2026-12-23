/* PM 2026-12-21: "ensure that the font style is consistent across all the
   screens", answered the same day: the Home look - Arimo for what is read,
   Tinos for every heading.

   Five families were loaded before this: Inter and Plus Jakarta Sans on the
   signed-in screens, Arimo and Tinos on Home, DM Sans and Tinos on the
   landing page - because each mockup was drawn in its own pair. One pair
   now, named once, so a screen that wants to look different changes colour,
   weight or size and never the family. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src/frontend");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CSS = read("app/globals.css");
const LAYOUT = read("app/layout.tsx");

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${e}`;
    if (statSync(join(ROOT, rel)).isDirectory()) tsxFiles(rel, out);
    else if (e.endsWith(".tsx")) out.push(rel);
  }
  return out;
}

describe("one pair, named once", () => {
  test("the two families are declared on :root and nowhere else", () => {
    assert.match(CSS, /--font-body: "Arimo"/);
    assert.match(CSS, /--font-head: "Tinos", Georgia, serif;/);
    const declared = (CSS.match(/font-family: [^;]+;/g) ?? [])
      .filter((d) => !/var\(--font-(body|head)\)/.test(d))
      .filter((d) => !/inherit/.test(d))
      .filter((d) => !/var\(--lp-(sans|serif)\)/.test(d));
    assert.deepEqual(declared, [], "every other rule names the variables");
  });

  test("the landing page and Home read the same two", () => {
    assert.match(CSS, /--lp-serif: var\(--font-head\);/);
    assert.match(CSS, /--lp-sans: var\(--font-body\);/);
    assert.match(CSS, /\.hm \{ font-family: var\(--font-body\); \}/);
  });

  test("body is the body face", () => {
    assert.match(CSS, /body \{\s*\n\s*font-family: var\(--font-body\);/);
  });

  test("every heading class is the heading face", () => {
    for (const h of [".h1", ".h2"]) {
      const block = CSS.slice(CSS.indexOf(`\n${h} {`), CSS.indexOf(`\n${h} {`) + 200);
      assert.match(block, /font-family: var\(--font-head\);/, `${h} uses the heading face`);
    }
  });
});

describe("no screen keeps a family of its own", () => {
  test("no .tsx names a font family except through the variables", () => {
    const offenders: string[] = [];
    for (const f of [...tsxFiles("app"), ...tsxFiles("components")]) {
      if (f.endsWith("components/Logo.tsx")) continue;   // a brand mark, not text
      for (const m of read(f).match(/fontFamily[:=][^,}\n]+/g) ?? []) {
        if (!/var\(--font-(head|body)\)/.test(m) && !/inherit/.test(m)) offenders.push(`${f}: ${m.trim()}`);
      }
    }
    assert.deepEqual(offenders, [], "every inline family is a variable");
  });

  test("only the two faces are loaded - and Plus Jakarta Sans for the wordmark alone", () => {
    assert.match(LAYOUT, /family=Arimo:wght@400;500;600;700/);
    assert.match(LAYOUT, /family=Tinos:wght@400;700/);
    assert.ok(!/family=Inter/.test(LAYOUT), "Inter is no longer fetched");
    assert.ok(!/family=DM\+Sans/.test(LAYOUT), "DM Sans is no longer fetched");
    assert.match(LAYOUT, /family=Plus\+Jakarta\+Sans:wght@800/);
    assert.match(read("components/Logo.tsx"), /fontFamily="Plus Jakarta Sans, sans-serif"/,
      "and it is read by the wordmark only");
  });
});
