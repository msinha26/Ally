/* The database and the code, kept in step.
 
   Checked against the LIVE project on 2026-12-20 (PostgREST's own OpenAPI
   introspection, which lists every exposed table and column). It had:
 
     - 15 of the 23 tables the code writes to. account_deletions,
       chatbot_feedback, chatbot_messages, chatbot_sessions,
       response_feedback, saved_picks, search_events and sessions did not
       exist, so every write to them 404'd;
     - no users.deleted_at, so the account-deletion stamp 400'd;
     - seven of the ten pick_feedback_action values - no 'unsave',
       'unlike' or 'undislike' - so every un-bookmark 400'd.
 
   All of it silent: persist.mirror catches its own failures by design, so
   a ledger write can never break a screen, and a rejected write is
   indistinguishable from a healthy one from inside the app.
 
   Every one of those was ALREADY declared in supabase/schema.sql. The file
   had simply never been applied past a certain point, and it could not be
   re-applied because its `create type` statements aborted on a database
   that already had the types. Both halves are fixed: the file is
   re-runnable, and this test stops the code drifting away from it again. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..");
const SCHEMA = readFileSync(join(root, "supabase", "schema.sql"), "utf8");
const PERSIST = readFileSync(join(root, "src", "frontend", "lib", "persist.ts"), "utf8");

/** Every table the mirror reads or writes. */
const codeTables = (): string[] => {
  const named = [...PERSIST.matchAll(/sb(?:Insert|Upsert|Update|Delete|Select)\(\s*"([a-z_]+)"/g)]
    .map((m) => m[1]!);
  /* The account purge loops a list rather than naming each one inline. */
  const purge = /const tables = \[([\s\S]*?)\];/.exec(PERSIST)?.[1] ?? "";
  const looped = [...purge.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
  return [...new Set([...named, ...looped])].sort();
};

describe("every table the code touches is declared", () => {
  test("the list is not empty, or this test proves nothing", () => {
    assert.ok(codeTables().length >= 20, `found only ${codeTables().length} tables`);
  });

  for (const t of codeTables()) {
    test(`${t}`, () => {
      assert.match(SCHEMA, new RegExp(`create table if not exists ${t}\\b`),
        `the code writes to ${t}, and supabase/schema.sql does not create it`);
    });
  }
});

describe("the schema file can be applied to a database that is partly there", () => {
  test("no bare create type - each one is skipped if it exists", () => {
    assert.ok(!/^create type /m.test(SCHEMA),
      "a bare `create type` aborts the whole run on an existing database, " +
      "which is why the file stopped being applied");
    assert.equal((SCHEMA.match(/exception when duplicate_object then null; end \$\$;/g) ?? []).length,
      (SCHEMA.match(/create type \w+ as enum/g) ?? []).length,
      "every enum must be guarded");
  });

  test("tables and columns are conditional", () => {
    assert.ok(!/^create table (?!if not exists)/m.test(SCHEMA));
    assert.ok(!/^alter table \w+ add column (?!if not exists)/m.test(SCHEMA));
  });

  test("a value added to an existing enum is altered in, not just listed", () => {
    /* `create type` is skipped on a database that has the type, so a new
       member listed only there never arrives. */
    for (const v of ["unsave", "unlike", "undislike"]) {
      assert.match(SCHEMA,
        new RegExp(`alter type pick_feedback_action add value if not exists '${v}'`),
        `'${v}' would never reach a database that already has the type`);
    }
  });
});

describe("the columns the code writes exist", () => {
  test("users.deleted_at, which the account deletion stamps", () => {
    assert.match(PERSIST, /sbUpdate\("users", `id=eq\.\$\{mirrorUuid\(userId\)\}`, \{ deleted_at/);
    assert.match(SCHEMA, /alter table users add column if not exists deleted_at timestamptz;/);
  });

  test("saved_picks.note, where the bookmark's note goes", () => {
    assert.match(PERSIST, /sbUpdate\(\s*"saved_picks",[\s\S]*?\{ note \}/);
    assert.match(SCHEMA, /create table if not exists saved_picks \([\s\S]*?note text/);
  });

  test("saved_picks.app_key, which the unsave form posts back", () => {
    assert.match(SCHEMA, /alter table saved_picks add column if not exists app_key text;/);
  });
});
