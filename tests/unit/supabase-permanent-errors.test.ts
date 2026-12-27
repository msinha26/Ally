/* Production, 2026-12-27. /home had an EIGHT SECOND median, and the function
   log said why, over and over:

     [hydrateUserContent] chatbot_dismissed read failed 3x - supabase
     chatbot_sessions GET 400: {"code":"42703","message":"column
     chatbot_sessions.dismissed_at does not exist"}

   The column was declared in schema.sql and never applied to the live
   database. requireUser() hydrates on EVERY request, and the strict reader
   retried that 400 three times with 400ms between - about 2.2 seconds added
   to every authenticated page, to re-discover a fact that could not change.

   The column is a separate fix (20261227b). This is the other half: a
   failure the retry cannot address must not be retried. Getting the line
   between the two wrong is expensive in both directions - retry a missing
   column and every page crawls; give up on a timeout and a cold lambda
   loses data it could have had on the second try.

   Run: node --test --experimental-strip-types tests/unit/supabase-permanent-errors.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isPermanentSchemaError } from "../../src/frontend/lib/supabase.ts";

const err = (m: string) => new Error(m);

describe("faults no retry can fix - give up at once", () => {
  test("THE REPORTED ONE: a column the database does not have", () => {
    assert.ok(isPermanentSchemaError(err(
      'supabase chatbot_sessions GET 400: {"code":"42703","details":null,"hint":null,'
      + '"message":"column chatbot_sessions.dismissed_at does not exist"}')));
  });

  test("and its write half, which PostgREST reports differently", () => {
    assert.ok(isPermanentSchemaError(err(
      'supabase chatbot_sessions POST 400: {"code":"PGRST204","message":"Could not find '
      + "the 'dismissed_at' column of 'chatbot_sessions' in the schema cache\"}")));
  });

  test("a missing table, and a malformed query", () => {
    assert.ok(isPermanentSchemaError(err('supabase nope GET 400: {"code":"42P01"}')));
    assert.ok(isPermanentSchemaError(err('supabase x GET 400: {"code":"PGRST100"}')));
  });

  test("and being refused outright", () => {
    for (const m of ["supabase x GET 401: bad key", "supabase x GET 403: denied",
                     "supabase x GET 404: no route"])
      assert.ok(isPermanentSchemaError(err(m)), m);
  });
});

describe("faults that genuinely come and go - keep retrying", () => {
  test("the server being unwell", () => {
    for (const m of ["supabase x GET 500: boom", "supabase x GET 502: bad gateway",
                     "supabase x GET 503: unavailable", "supabase x GET 504: gateway timeout"])
      assert.ok(!isPermanentSchemaError(err(m)), m);
  });

  test("the 4xx codes that are about TIMING, not about the request being wrong", () => {
    for (const m of ["supabase x GET 408: request timeout",
                     "supabase x GET 425: too early",
                     "supabase x GET 429: rate limited"])
      assert.ok(!isPermanentSchemaError(err(m)), `${m} must be retried`);
  });

  test("a dropped socket or an abort carries no status at all", () => {
    for (const m of ["fetch failed", "The operation was aborted",
                     "terminated", "socket hang up"])
      assert.ok(!isPermanentSchemaError(err(m)), `${m} must be retried`);
  });

  test("a non-Error rejection does not throw this helper", () => {
    assert.equal(isPermanentSchemaError("fetch failed"), false);
    assert.equal(isPermanentSchemaError(null), false);
    assert.equal(isPermanentSchemaError(undefined), false);
  });
});

describe("the hydration loop actually uses it", () => {
  test("fetchStrict3 breaks out instead of sleeping three times", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      new URL("../../src/frontend/lib/store.ts", import.meta.url), "utf8");
    const loop = src.slice(src.indexOf("async function fetchStrict3"),
                           src.indexOf("export async function hydrateUserContent"));
    assert.match(loop, /if \(isPermanentSchemaError\(e\)\) break;/);
    assert.ok(loop.indexOf("isPermanentSchemaError") < loop.indexOf("setTimeout"),
      "the check must come BEFORE the 400ms sleep, or it saves nothing");
  });
});
