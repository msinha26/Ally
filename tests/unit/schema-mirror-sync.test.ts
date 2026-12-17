/* Constitutional audit 2026-12-16: every table the Supabase mirror writes
   to must exist in supabase/schema.sql (with RLS on) - otherwise the inserts
   fail silently in the mirror. This test keeps the two in sync.

   Run: node --test tests/unit/schema-mirror-sync.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const SCHEMA = readFileSync(join(ROOT, "supabase/schema.sql"), "utf8");
const PERSIST = readFileSync(join(ROOT, "src/frontend/lib/persist.ts"), "utf8");

const tables = [...new Set([...PERSIST.matchAll(/sb(?:Insert|Upsert|Delete|Update)\(\s*"([a-z_]+)"/g)].map((m) => m[1]))];

describe("every mirrored table exists in the schema, with RLS", () => {
  test(`mirror writes to: ${tables.join(", ")}`, () => {
    assert.ok(tables.length >= 10, "the mirror writes to the expected set of tables");
    /* users is the FK root the schema deliberately leaves without RLS (the
       service key writes it; no client key exists) - every other mirrored
       table must have RLS on. */
    for (const t of tables) {
      assert.match(SCHEMA, new RegExp(`create table if not exists ${t} \\(`), `schema has table ${t}`);
      if (t !== "users") {
        assert.match(SCHEMA, new RegExp(`alter table ${t} enable row level security`), `RLS on ${t}`);
      }
    }
  });

  test("the chat/traceability tables exist: sessions, search_events, saved_picks, response_feedback, chatbot_*", () => {
    for (const t of ["sessions", "search_events", "saved_picks", "response_feedback",
      "chatbot_sessions", "chatbot_messages", "chatbot_feedback"]) {
      assert.match(SCHEMA, new RegExp(`create table if not exists ${t} \\(`), `missing ${t}`);
    }
  });
});

test("picks upsert conflicts on the (request_id, rank) unique constraint, not id (PM 2026-12-17 409 fix)", () => {
  const p = readFileSync(join(ROOT, "src/frontend/lib/persist.ts"), "utf8");
  assert.match(p, /sbUpsert\("picks",[\s\S]*?"request_id,rank"\)/);
});

test("the pick_feedback_action enum includes unsave (PM 2026-12-17 400 fix)", () => {
  const schema = readFileSync(join(ROOT, "supabase/schema.sql"), "utf8");
  assert.match(schema, /pick_feedback_action as enum \([^)]*'unsave'[^)]*\)/);
});
