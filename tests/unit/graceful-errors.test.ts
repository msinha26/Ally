/* Constitutional audit 2026-12-16: runtime errors must be handled
   gracefully - a global error boundary, and no page-level await of the
   curation pipeline that can 500 the screen.

   Run: node --test tests/unit/graceful-errors.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const APP = join(import.meta.dirname, "..", "..", "src", "frontend", "app");
const ERROR_BOUNDARY = join(APP, "error.tsx");
const PICKS_PAGE = readFileSync(join(APP, "(app)/picks/[placeId]/page.tsx"), "utf8");
const HOME = readFileSync(join(APP, "(app)/home/page.tsx"), "utf8");

describe("graceful runtime errors", () => {
  test("a global error boundary exists and offers a retry", () => {
    assert.ok(existsSync(ERROR_BOUNDARY), "app/error.tsx exists");
    const src = readFileSync(ERROR_BOUNDARY, "utf8");
    assert.match(src, /export default function ErrorBoundary/);
    assert.match(src, /reset: \(\) => void/);
    assert.match(src, /reset\(\);/, "the retry path still exists");
    assert.match(src, /window\.location\.reload\(\)/, "a stale Server Action id reloads once instead of looping (PM 2026-12-24)");
    assert.match(src, /Something went wrong/);
  });

  test("the pick detail page guards the curation pipeline", () => {
    assert.match(PICKS_PAGE, /try \{\s*await forYou\(\);\s*\} catch/);
  });

  test("Home reads every rail through safeRail", () => {
    assert.match(HOME, /await safeRail\(essentials\(\)/);
    assert.match(HOME, /await safeRail\(forYou\(\)/);
    assert.match(HOME, /safeRail\(eventsForHome\(\)/);
  });
});
