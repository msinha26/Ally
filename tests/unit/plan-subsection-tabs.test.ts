/* PM rule 2026-12-09, verbatim: "When the different subsections in the
   milestone are clicked one at a time, the correesponding questions
   which belong to the subsection must be displayed. This means that in
   the screen only those questions should be displayed which belong to
   selected subsections. By default, when user lands on the screen the
   1st subsection must be selected. When a subsection is selected it
   will be slightly dark grayed." (screenshot: the settle-in plan's
   milestone bar with its subsection labels, every subsection's
   questions stacked on one long screen at once).

   The milestone's subsections are the navigation now. Clicking one
   shows ONLY that subsection's questions; the first subsection is
   selected when the person lands on the screen; the selected
   subsection's label is slightly dark grayed. The bar keeps showing
   every subsection's fill, and the questions themselves, their x, their
   Done and Skip and the informational cards are unchanged - only WHICH
   subsection is on screen is new. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan");
const SECTIONS = readFileSync(join(ROOT, "PlanSections.tsx"), "utf8");
const BAR = readFileSync(join(ROOT, "MilestoneBar.tsx"), "utf8");
const PAGE = readFileSync(join(ROOT, "page.tsx"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\/[^\n]*/g, "");

describe("only the selected subsection's questions are displayed (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim at the changed sites", () => {
    const quote = /When the different subsections in\s+the\s+milestone are clicked one at a time, the correesponding\s+questions\s+which belong to the subsection must be displayed\./;;
    assert.match(SECTIONS, quote, "PlanSections carries the quote");
    assert.match(PAGE, quote, "the page carries the quote");
    assert.match(BAR, /PM rule 2026-12-09, verbatim: "When the different subsections in/);
  });

  test("the 1st subsection is selected by default when the person lands", () => {
    const body = stripComments(SECTIONS);
    assert.match(body, /useState\(sections\[0\]\?\.key \?\? ""\)/);
  });

  test("only the selected subsection's content is rendered", () => {
    const body = stripComments(SECTIONS);
    assert.match(body, /const showing = sections\.find\(\(s\) => s\.key === selected\) \?\? sections\[0\]/);
    assert.match(body, /\{showing && <div className="section">\{showing\.content\}<\/div>\}/);
    assert.ok(!/\bgroups\.map\(/.test(body), "nothing renders every subsection at once here");
  });

  test("the page no longer stacks every subsection's questions on one screen", () => {
    const body = stripComments(PAGE);
    assert.match(body, /<PlanSections\s+sections=\{groups\.map\(\(g\) => \(\{/);
    assert.ok(!/\{groups\.map\(\(g\) => \(\s*<div key=\{g\.group\} className="section">/.test(body),
      "the old render-every-section stack is gone");
    assert.match(body, /<PlanStepRow key=\{s\.id\} step=\{s\} \/>/, "the to do rows still render, per subsection");
  });

  test("each subsection's questions travel with it: label, info cards and rows", () => {
    const body = stripComments(PAGE);
    assert.match(body, /content: \(\s*<>\s*<p className="label">\{GROUP_LABEL\[g\.group\] \?\? g\.group\}<\/p>/);
    assert.match(body, /g\.group === "transport" && info\.map/, "the getting-around info cards stay with their subsection");
  });
});

describe("clicking a subsection selects it, and the selected one is slightly dark grayed", () => {
  test("the bar's segments and labels are buttons that select the subsection", () => {
    const body = stripComments(BAR);
    assert.match(body, /onSelect\?: \(key: string\) => void/);
    assert.match(body, /onClick=\{\(\) => onSelect!\(s\.key\)\}/);
    assert.match(body, /aria-pressed=\{isSelected\(s\.key\)\}/);
  });

  test("the selected subsection is slightly dark grayed, not a heavy fill", () => {
    const body = stripComments(BAR);
    assert.match(body, /background: isSelected\(s\.key\) \? "rgba\(0,0,0,0\.07\)" : "none"/);
    assert.match(body, /fontWeight: isSelected\(s\.key\) \? 600 : 400/);
  });

  test("the display-only bar shape survives for any caller without onSelect", () => {
    const body = stripComments(BAR);
    assert.match(body, /const clickable = typeof onSelect === "function"/);
    assert.match(body, /className="muted"/, "the plain label span is still there for the non-clickable bar");
  });

  test("the progress bar still shows every subsection's fill, selected or not", () => {
    const body = stripComments(BAR);
    assert.match(body, /aria-label=\{steps\.map\(\(s\) => `\$\{s\.label\}: \$\{s\.done\} of \$\{s\.total\} done`\)\.join\("\. "\)\}/);
    assert.match(body, /boxShadow: complete \? "inset 0 0 0 1px var\(--done-line\)" : "none"/);
  });
});
