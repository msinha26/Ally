/* PM 2026-12-21: "ensure that the font style is consistent across all the
   screens". PM 2026-12-24: "Keep the same font family - Tinos serif for all
   the text across all the screens in Ally" - so --font-body and --font-head
   now BOTH name Tinos, and Arimo/Inter/DM Sans are no longer fetched. One
   family, named once: a screen that wants to look different changes colour,
   weight or size, never the family. */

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

describe("one family, named once (PM 2026-12-24: Tinos serif for ALL text)", () => {
  test("body and head both name Tinos on :root, and nowhere else", () => {
    assert.match(CSS, /--font-body: "Tinos", Georgia, serif;/);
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

  test("only Tinos is loaded for text - and Plus Jakarta Sans for the wordmark alone", () => {
    assert.match(LAYOUT, /family=Tinos:wght@400;700/);
    assert.ok(!/family=Arimo/.test(LAYOUT), "Arimo is no longer fetched - every screen reads Tinos (PM 2026-12-24)");
    assert.ok(!/family=Inter/.test(LAYOUT), "Inter is no longer fetched");
    assert.ok(!/family=DM\+Sans/.test(LAYOUT), "DM Sans is no longer fetched");
    assert.match(LAYOUT, /family=Plus\+Jakarta\+Sans:wght@800/);
    assert.match(read("components/Logo.tsx"), /fontFamily="Plus Jakarta Sans, sans-serif"/,
      "and it is read by the wordmark only");
  });
});

describe("the onboarding helper footnote (PM 2026-12-24)", () => {
  test("reads in the heading face, non-bold, 12px muted", () => {
    const PAGE = read("app/onboarding/OnboardingFlow.tsx");
    const m = PAGE.match(/<p className="muted" style=\{\{([^}]*)\}\}>[\s\S]*?Ally asks up front/);
    assert.ok(m, "the helper footnote is the muted 12px paragraph under the question");
    assert.match(m![1], /fontFamily: "var\(--font-head\)"/, "Tinos serif via the variable");
    assert.match(m![1], /fontWeight: 400/, "non-bold");
    assert.match(m![1], /fontSize: 12/);
    assert.match(PAGE, /<p className="muted" style=\{\{[^}]*\}\}>[\s\S]*?Ally asks up front/, "still .muted = --ink-muted gray");
  });
});

test("the 'Show this summary to others' block names the app family explicitly (PM 2026-12-24)", () => {
  const review = read("app/onboarding/review/ReviewForm.tsx");
  const controls = read("app/(app)/me/Controls.tsx");
  assert.match(review, /fontFamily: "var\(--font-body\)"[\s\S]*?Until you turn this on, nobody sees it\./,
    "the review-screen helper note pins var(--font-body)");
  assert.match(review, /fontFamily: "var\(--font-body\)"[\s\S]*?Show this summary to others/,
    "the review-screen label pins var(--font-body)");
  assert.match(controls, /Show this summary to others[\s\S]*?fontFamily: "var\(--font-body\)"|fontFamily: "var\(--font-body\)"[\s\S]*?Show this summary to others/,
    "the settings-screen label pins var(--font-body)");
});

test("PM 2026-12-27: 'Show this summary to others' hugs its checkbox (right-aligned group)", () => {
  const controls = read("app/(app)/me/Controls.tsx");
  assert.match(controls, /<label className="st-row st-row-right">[\s\S]*?Show this summary to others/);
  assert.match(CSS, /\.st-row-right \{ justify-content: flex-end; gap: 10px; \}/);
});
