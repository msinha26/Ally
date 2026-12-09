import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/* PM 2026-12-09, verbatim: "use the design language of perfect.com in
   Ally." The reference (the PM's screenshot of perfect.com) is starkly
   minimal: plain white ground, black type and mark, clean sans-serif,
   generous whitespace - a MONOCHROME language. These pins hold that
   language at token level: the pink accent system is now black, white
   and grey; the decorative warm washes are gone; and the colours that
   carry MEANING (danger, safe, warn, done) and the amber lantern (the
   brand mark, and the only thing separating a liked heart from an
   unliked one) survive on purpose. */

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const css = readFileSync(join(FRONTEND, "app", "globals.css"), "utf8");
const map = readFileSync(join(FRONTEND, "components", "GoogleAreaMap.tsx"), "utf8");

const PINKS = ["#f2a7b8", "#d9708c", "#8c2f4b", "#4a1a2c", "#fde6ec", "#eb97ab"];

test("the accent system is monochrome: black, white and grey, not pink", () => {
  if (!/--accent: #000000;/.test(css)) throw new Error("--accent is not black");
  if (!/--accent-ink: #ffffff;/.test(css)) throw new Error("--accent-ink is not white");
  if (!/--accent-deep: #000000;/.test(css)) throw new Error("--accent-deep is not black");
  if (!/--accent-mid: #17171c;/.test(css)) throw new Error("--accent-mid is not near-black");
  if (!/--accent-soft: #f1f1f3;/.test(css)) throw new Error("--accent-soft is not grey");
});

test("no pink of the retired accent palette remains in the app chrome", () => {
  for (const hex of PINKS) {
    if (css.toLowerCase().includes(hex))
      throw new Error(`retired accent hex ${hex} still present in globals.css`);
  }
  if (map.includes("#8c2f4b"))
    throw new Error("the map radius circle still draws in the retired deep pink");
  if (!map.includes("#121a2b"))
    throw new Error("the map radius circle does not draw in the ink");
});

test("the app shell sits on a plain white ground, no decorative wash", () => {
  const appBlock = css.match(/\.app \{[\s\S]*?\n\}/)?.[0] ?? "";
  if (!appBlock) throw new Error("could not locate the .app shell rule");
  if (/radial-gradient/.test(appBlock))
    throw new Error("the .app shell still carries a decorative radial wash");
  if (/warm-wash[\s\S]{0,600}background:\s*radial-gradient/.test(css))
    throw new Error("the warm wash still paints colour");
  if (!/\.warm-wash::before[\s\S]*?background: none;/.test(css))
    throw new Error("the warm wash no longer paints nothing");
  if (!/\.state-card \{[\s\S]*?background: var\(--surface\);/.test(css))
    throw new Error("the empty-state card still carries an amber tint");
});

test("black controls stay legible: a hover never turns white-on-white", () => {
  if (!/\.btn:hover \{ background: #26262c;/.test(css))
    throw new Error("the primary button's hover is not the monochrome dark hover");
  if (/a:hover \{ color: var\(--accent-ink\); \}/.test(css))
    throw new Error("link hover still uses --accent-ink, which is white now: invisible on white");
});

test("semantic colour survives the monochrome: danger, safe, warn, done", () => {
  for (const tok of ["--danger: #b42318", "--safe-ink: #17603f", "--warn-ink: #8a5a12", "--done: #2e7d52"])
    if (!css.includes(tok)) throw new Error(`semantic token ${tok} was removed`);
});

test("the amber lantern stays: the brand mark and the liked-state distinction", () => {
  if (!/--lantern: #f2a541;/.test(css))
    throw new Error("the lantern brand mark was retired; it is Ally's logo, like perfect.com's own mark");
  if (!/--lantern-ink: #8a5a12;/.test(css))
    throw new Error("the lantern ink was removed: a LIKED pick would read exactly like an unliked one");
});

test("the PM instruction is quoted verbatim at the changed sites", () => {
  if (!css.includes("use the design language of perfect.com in"))
    throw new Error("the verbatim PM instruction is missing from globals.css");
  if (!map.includes("use the design language of"))
    throw new Error("the verbatim PM instruction is missing from the map radius change");
});
