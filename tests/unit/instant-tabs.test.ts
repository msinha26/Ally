/* PM 2026-12-24, two requests:
   1. "the moment he taps, the screen should open and load immediately" -
      every tab page is force-dynamic (client staleTime 0 by default), so
      each tap waited on the server. Now the nav links prefetch their
      route and next.config sets experimental.staleTimes.dynamic = 30, so
      the router serves the prefetched payload on tap; a loading.tsx in
      (app) paints an instant shell while anything still loads.
   2. The plan screen's empty-category sentence "Nothing here yet - add an
      item here to file it under this section." is removed. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const FE = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(FE, p), "utf8");

const CONFIG = read("next.config.ts");
const NAV = read("components/Nav.tsx");
const SECTION = read("app/(app)/plan/PlanSection.tsx");

describe("tab-to-tab navigation opens immediately", () => {
  test("dynamic route payloads stay fresh in the client router for 30s", () => {
    assert.match(CONFIG, /staleTimes:\s*\{\s*dynamic:\s*30,\s*static:\s*300\s*\}/);
  });

  test("every side-nav tab link prefetches its route", () => {
    const links = NAV.match(/<Link key=\{t\.id\} href=\{t\.href\} prefetch=\{true\} className="side-link"/g);
    assert.equal(links?.length, 1, "side nav tab links carry prefetch={true}");
  });

  test("every bottom-nav tab link prefetches its route", () => {
    assert.match(NAV, /<Link key=\{t\.id\} href=\{t\.href\} prefetch=\{true\} className="bottom-link"/);
  });

  test("the logo link home prefetches too", () => {
    assert.match(NAV, /<Link href="\/home" prefetch=\{true\}/);
  });

  test("an (app) loading shell paints instantly while a page payload loads", () => {
    const loadingPath = join(FE, "app", "(app)", "loading.tsx");
    assert.ok(existsSync(loadingPath), "app/(app)/loading.tsx exists");
    const loading = read("app/(app)/loading.tsx");
    assert.match(loading, /role="status"/);
    assert.match(loading, /export default function Loading/);
  });
});

describe("plan screen: empty category shows no helper sentence", () => {
  test("the 'Nothing here yet' line is gone from PlanSection (comments stripped)", () => {
    const noComments = SECTION.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
    assert.doesNotMatch(noComments, /Nothing here yet/);
    assert.doesNotMatch(noComments, /add an item here to file it under this section/);
  });

  test("the ADD button still renders for non-transport sections", () => {
    assert.match(SECTION, /group !== "transport" && \(/);
    assert.match(SECTION, /className="pl-add"/);
  });
});

describe("plan Done-section empty message", () => {
  test("PM 2026-12-24: the 'Getting around stays at the bottom either way' clause is removed", () => {
    const PLAN = read("app/(app)/plan/page.tsx");
    const noComments = PLAN.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
    assert.match(noComments, /No planned task is done yet\. When you slide a task to Done, it lands here under its category\./);
    assert.doesNotMatch(noComments, /stays at the bottom either way/);
  });
});

describe("landing hero lead is justified to the container width", () => {
  test("PM 2026-12-24: .lp-lead has text-align justify and no max-width cap", () => {
    const CSS = read("app/globals.css");
    const rule = CSS.match(/\.lp-lead \{[^}]+\}/);
    assert.ok(rule, ".lp-lead rule exists");
    assert.match(rule[0], /text-align:\s*justify/);
    assert.doesNotMatch(rule[0], /max-width/);
  });
});
