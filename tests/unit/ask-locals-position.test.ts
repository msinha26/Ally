import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

/* PM 2026-12-16, verbatim: "REMOVE ASK LOCAL FROM THE CURATION PAGE." The
   Home screen no longer carries any ask-locals entry point: not the CTA
   under the heading, not the empty-state offers on the three rails, not the
   per-area links in the housing corner. Asking still has its own screen,
   reached from the nav. */

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const homePage = readFileSync(
  join(FRONTEND, "app", "(app)", "home", "page.tsx"),
  "utf8",
);

test("no AskLocalsCta anywhere on Home", () => {
  const count = (homePage.match(/<AskLocalsCta/g) ?? []).length;
  if (count !== 0)
    throw new Error(`Ask locals must be removed from the curation page, found ${count} CTA(s)`);
});

test("no 'Ask locals instead' offers in the rail empty states", () => {
  const code = homePage.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const count = (code.match(/Ask locals instead/g) ?? []).length;
  if (count !== 0)
    throw new Error(`Ask locals must be removed from the curation page, found ${count} empty-state offer(s)`);
});

test("no ask-locals links in the housing corner either", () => {
  if (/mode=housing/.test(homePage) || /Ask locals/.test(homePage.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")))
    throw new Error("an ask-locals link remains on the curation page");
});

test("the nav highlights Chats on the question/answer routes, not Home", () => {
  const nav = readFileSync(join(FRONTEND, "components", "Nav.tsx"), "utf8");
  const fn = /function activeTab[\s\S]*?\n}/.exec(nav)![0];
  assert.match(fn, /startsWith\("\/chats"\) \|\| pathname\.startsWith\("\/ask"\) \|\| pathname\.startsWith\("\/requests"\)/);
});
