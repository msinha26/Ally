/* The Home outage of 2026-12-27, root cause and its three guards.
 *
 * REPORTED: "/home shows 'Something went wrong'. Try again does nothing.
 * Reloading shows the loader, then the same error." Deterministic, and
 * permanent - the person could not reach Home at all.
 *
 * THE CHAIN, each link read from the code:
 *
 *   1. A cold lambda holds no picks in memory, so a like or a bookmark
 *      on a card lands in mirrorFeedbackRow with `effPick` undefined.
 *   2. The pick row it mirrors was built with `reason: ... ?? ""`, and
 *      ensureBookmarkParentsStrict did the same.
 *   3. picks.reason is `text not null` - and "" is NOT null, so the
 *      database accepted it. Constitution rule 1 claims "a pick cannot
 *      be stored without a distance and a reason, because the database
 *      refuses it". It did not refuse it.
 *   4. A later cold lambda hydrated that row back.
 *   5. PickCard throws on an empty reason (Trust.tsx, PRD 8.1) - by
 *      design, it is rule 1's last line of defence.
 *   6. app/error.tsx caught it. The poisoned row is PERSISTED, so every
 *      reload reproduced it exactly.
 *
 * The invariant in PickCard is RIGHT and stays. What was missing is that
 * nothing upstream of it kept the promise rule 1 makes, so a data defect
 * became a total screen outage with no way back.
 *
 * Run: node --test --experimental-strip-types tests/unit/pick-reason-never-empty.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { safeReason, FALLBACK_REASON } from "../../src/frontend/lib/persist.ts";

const read = (p: string) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");

describe("safeReason: the one place an empty reason is healed", () => {
  test("the fallback is itself a legal reason - the invariant it feeds would accept it", () => {
    /* Trust.tsx throws on `!reason.trim()`. A fallback that failed that
       test would move the crash, not fix it. */
    assert.ok(FALLBACK_REASON.trim().length > 0, "the fallback must not be empty");
  });

  test("an empty, blank or missing reason becomes the fallback", () => {
    for (const bad of ["", "   ", "\t\n ", null, undefined]) {
      assert.equal(safeReason(bad), FALLBACK_REASON, `${JSON.stringify(bad)} must be healed`);
    }
  });

  test("a real reason is passed through untouched - healing must never overwrite", () => {
    /* ensureBookmarkParentsStrict upserts with resolution=ignore-duplicates,
       so a good row is never clobbered; this keeps the in-memory half as
       careful as the database half. */
    for (const good of ["quiet, leafy", "close to the station", "a"]) {
      assert.equal(safeReason(good), good);
    }
  });

  test("surrounding whitespace is trimmed, so ' x ' can never reach the card as ' x '", () => {
    assert.equal(safeReason("  quiet, leafy  "), "quiet, leafy");
  });
});

describe("the three guards against a reason-less pick", () => {
  test("guard 1 - no write site mints a pick with an empty reason", () => {
    const persist = read("lib/persist.ts");
    const store = read("lib/store.ts");
    assert.doesNotMatch(persist, /reason: pick\?\.reason \?\? ""/,
      "ensureBookmarkParentsStrict must not write an empty reason");
    assert.doesNotMatch(store, /reason: effPick\?\.reason \?\? ""/,
      "mirrorFeedbackRow must not write an empty reason");
  });

  test("guard 2 - hydration heals a row that is already poisoned in the database", () => {
    /* The rows written before this fix are still out there. Without this
       guard the person stays locked out of Home until someone edits the
       database by hand. */
    const persist = read("lib/persist.ts");
    /* Scoped to the picks hydration. lanternEvents maps its own `reason`
       the old way on purpose - those are enum codes, and that mapper
       already drops the empties with a .filter. */
    const start = persist.indexOf("select=app_key,request_id,rank,name,reason");
    assert.ok(start > 0, "the picks hydration select must still be findable");
    const block = persist.slice(start, persist.indexOf("}));", start));
    assert.match(block, /reason: safeReason\(/,
      "the picks hydration must route through safeReason");
  });

  test("guard 3 - the database actually refuses it, as rule 1 says it does", () => {
    const schema = readFileSync(
      join(import.meta.dirname, "..", "..", "supabase/schema.sql"), "utf8");
    assert.match(schema, /picks[\s\S]*?reason[\s\S]*?check[\s\S]*?btrim/i,
      "picks.reason needs a non-empty CHECK - `text not null` lets \"\" through");
  });
});

describe("the error screen's own retry", () => {
  test("the fallback reload is actually reachable - a ref mutation re-runs no effect", () => {
    /* 8ecc85a added a 1.5s fallback reload, guarded by `if
       (!retrying.current) return` inside a `useEffect(..., [])`. At mount
       the ref is false, so the effect returns before scheduling anything;
       clicking mutates the ref, which re-runs no effect and triggers no
       render. The timeout was never set, so "Try again" still did nothing
       - the exact symptom the commit set out to fix. */
    const err = read("app/error.tsx");
    const hasDeadEffect = /useEffect\(\(\) => \{\s*if \(!retrying\.current\) return;[\s\S]*?\}, \[\]\)/.test(err);
    assert.equal(hasDeadEffect, false,
      "the reload must not depend on a ref read inside a mount-only effect");
  });
});
