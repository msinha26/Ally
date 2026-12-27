/* PM 2026-12-28: "Both the summary section in the settings screen and the
   profile section in the profile screen should show the last updated date
   time ... the moment user presses save after doing an update, we show the
   loader, and after the loader finishes, updated date and time must be
   shown next to the label on top of the text box - the 'Private to you',
   'Hidden' or 'Shown' label, just next to it."

   Both pills and both loaders already existed. What was missing was the
   DATA: profiles.updated_at and profile_public_summaries.updated_at have
   been written on every save since those tables existed, and neither was
   ever read back - so `savedAt` arrived undefined and the pill never
   rendered.

   Run: node --test --experimental-strip-types tests/unit/summary-last-updated.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../../src/frontend/${p}`, import.meta.url), "utf8");
const PERSIST = read("lib/persist.ts");
const STORE = read("lib/store.ts");
const PROFILE_PAGE = read("app/(app)/profile/page.tsx");
const SETTINGS_PAGE = read("app/(app)/settings/page.tsx");
const PRIVATE_FORM = read("app/(app)/profile/PrivateSummaryForm.tsx");
const CONTROLS = read("app/(app)/me/Controls.tsx");

describe("the moment of the save is read back out of the database", () => {
  test("the profile row returns updated_at", () => {
    assert.match(PERSIST, /updatedAt: r\.updated_at == null \? null : String\(r\.updated_at\),/);
    assert.match(PERSIST, /updatedAt: string \| null;/, "DbProfile declares it");
  });

  test("the public summary SELECTS it - it never used to", () => {
    const sel = PERSIST.match(/select=summary,visible,agreed_at[^`]*/g) ?? [];
    assert.ok(sel.length >= 2, "both the strict and the plain reader");
    for (const q of sel) {
      assert.ok(q.includes("updated_at"), `a reader still omits updated_at: ${q}`);
    }
  });
});

describe("it survives a cold lambda, and it is right immediately", () => {
  test("hydration carries both", () => {
    assert.match(STORE, /p\.summaryUpdatedAt = profileRow\.updatedAt;/);
    assert.match(STORE, /me\.publicSummary\.updatedAt = publicSummary\.updatedAt;/);
  });

  test("and each save stamps it in process, so the pill is right when the loader clears", () => {
    /* Waiting for the next hydration would leave the person staring at a
       finished save with no date beside it - which is the thing being
       asked for. */
    assert.match(STORE, /profile\(\)\.summaryUpdatedAt = nowIso\(\);/);
    assert.match(STORE, /me\.publicSummary\.updatedAt = nowIso\(\);/);
  });
});

describe("both screens are given it, and show it beside the label", () => {
  test("the profile screen passes savedAt", () => {
    assert.match(PROFILE_PAGE, /<PrivateSummaryForm summary=\{p\.summaryPrivate\} savedAt=\{p\.summaryUpdatedAt \?\? null\} \/>/);
  });

  test("the settings screen passes savedAt", () => {
    assert.match(SETTINGS_PAGE, /savedAt=\{m\.publicSummary\.updatedAt \?\? null\}/);
  });

  test("the pill sits next to 'Private to you', after the loader", () => {
    assert.match(PRIVATE_FORM, /Updated: \{stamp\(savedAt\)\}/);
    assert.ok(PRIVATE_FORM.indexOf("Updated: {stamp(savedAt)}") < PRIVATE_FORM.indexOf('"pill pill-neutral">Private to you'),
      "the date sits to the LEFT of the label");
    assert.match(PRIVATE_FORM, /<SavingNote \/>/, "the loader is what it appears after");
  });

  test("and next to Shown/Hidden on settings", () => {
    assert.match(CONTROLS, /Updated: \{stamp\(savedAt\)\}/);
    assert.ok(CONTROLS.indexOf("Updated: {stamp(savedAt)}") < CONTROLS.indexOf('{on ? "Shown" : "Hidden"}'));
    assert.match(CONTROLS, /<SavingNote \/>/);
  });

  test("nothing is shown before a first save - no invented date", () => {
    assert.match(PRIVATE_FORM, /\{savedAt && \(/);
    assert.match(CONTROLS, /\{savedAt && \(/);
  });
});
