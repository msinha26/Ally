/* Every onboarding question has somewhere structured to land.
 *
 * PM question 2026-12-06: "are all columns consistent with whats asked to
 * user or captured on UI?" They were not. An audit of the 32 questions
 * against supabase/schema.sql found 17 with no structured column: the
 * destination CITY (and every surface in the app is city-scoped), the
 * ARRIVAL DATE (the 90-day count's own anchor), languages, about_you,
 * looking_for, marital_status, stay_length, moved_with, weekdays,
 * free_time, meeting_people, housing, has_place, and the three consent
 * decisions rule 5 treats as explicit. Every one was still preserved as
 * raw text in onboarding_answers, so nothing was ever lost - but none of
 * it was queryable, which is what matching and any later report need.
 *
 * This test is the ratchet: add a question to lib/onboarding.ts and it
 * fails until the question has a column, or is declared private.
 *
 * Run: node --test tests/unit/answer-columns.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { QUESTIONS } from "../../src/frontend/lib/onboarding.ts";
import { PRIVATE_ANSWER_KEYS } from "../../src/frontend/lib/rules.ts";

const SQL = readFileSync(
  resolve(import.meta.dirname, "..", "..", "supabase", "schema.sql"),
  "utf8",
);

/** Column names a table owns, from `create table` plus every
    `add column if not exists` that targets it. */
function columnsOf(table: string): Set<string> {
  const cols = new Set<string>();
  const create = new RegExp(`create table if not exists ${table} \\(([\\s\\S]*?)\\n\\);`).exec(SQL);
  if (create) for (const m of create[1].matchAll(/^\s{2}([a-z_]+)\s/gm)) cols.add(m[1]);
  for (const alter of SQL.matchAll(new RegExp(`alter table ${table}\\b([\\s\\S]*?);`, "g"))) {
    for (const m of alter[1].matchAll(/add column if not exists ([a-z_]+)/g)) cols.add(m[1]);
  }
  return cols;
}

/* Where each question's answer is expected to land. A question whose answer
   is a code the app derives names the column that holds the code. */
const COLUMN_FOR: Record<string, { table: "users" | "profiles"; column: string }> = {
  name:           { table: "users",    column: "display_name" },
  is_new:         { table: "users",    column: "member_kind" },
  city:           { table: "users",    column: "city_id" },
  arrived_on:     { table: "users",    column: "arrived_on" },

  about_you:      { table: "profiles", column: "about_you" },
  looking_for:    { table: "profiles", column: "looking_for" },
  occupation:     { table: "profiles", column: "profession" },
  moved_from:     { table: "profiles", column: "moved_from" },
  native_place:   { table: "profiles", column: "native_place" },
  passion:        { table: "profiles", column: "passion" },
  hopes:          { table: "profiles", column: "goals" },
  weekdays:       { table: "profiles", column: "weekdays" },
  weekends:       { table: "profiles", column: "weekends" },
  free_time:      { table: "profiles", column: "free_time" },
  food_veg:       { table: "profiles", column: "eating_preferences" },
  food_drink:     { table: "profiles", column: "drinks" },
  languages:      { table: "profiles", column: "languages" },
  marital_status: { table: "profiles", column: "marital_status" },
  meeting_people: { table: "profiles", column: "meeting_people" },
  moved_reason:   { table: "profiles", column: "moved_reason" },
  moved_with:     { table: "profiles", column: "moved_with" },
  stay_length:    { table: "profiles", column: "stay_length" },
  housing:        { table: "profiles", column: "housing" },
  has_place:      { table: "profiles", column: "has_place" },
  home_area:      { table: "profiles", column: "home_area" },
  /* Back with the question (PM 2026-12-08: "Value for Office or value for
     college needs to be captured"). The column never left the schema; the
     mapping was dropped with the retired day-place question and the
     answer had nowhere to live. */
  anchor_address: { table: "profiles", column: "anchor_area" },
  /* PM 2026-12-08: "If the user has not found a place yet to stay long
     term, ask the user whether they intend to stay closer to office or
     college (preferred within 10 km radius)?" - the intent answer, stored
     as the option sentence the person picked. */
  anchor_nearer:  { table: "profiles", column: "anchor_near" },
  /* PM 2026-12-20: "this question should not be prompted if user is doing
     home school OR IF USER IS PROFESSIONAL / WORKING PERSON BUT WORKS FROM
     HOME ONLY" - the fact that gates anchor_address, stored as the option
     sentence the person picked. */
  anchor_goes_out: { table: "profiles", column: "anchor_goes_out" },
  absolute_nos:   { table: "profiles", column: "absolute_nos" },
  spend_max:      { table: "profiles", column: "spend_rupees" },
  open_to_meet:   { table: "profiles", column: "open_to_people" },
  checkin_ok:     { table: "profiles", column: "checkin_ok" },
  helper_role:    { table: "profiles", column: "helper_role" },
};

describe("every onboarding question has a structured home", () => {
  const users = columnsOf("users");
  const profiles = columnsOf("profiles");

  test("the schema parse found both tables (guards the test itself)", () => {
    assert.ok(users.size > 5, `users columns not parsed: ${[...users]}`);
    assert.ok(profiles.size > 15, `profiles columns not parsed: ${[...profiles]}`);
  });

  test("no question is left without a column or a privacy declaration", () => {
    const orphans: string[] = [];
    for (const q of QUESTIONS) {
      if (PRIVATE_ANSWER_KEYS.includes(q.key)) continue;
      if (!COLUMN_FOR[q.key]) orphans.push(q.key);
    }
    assert.deepEqual(
      orphans, [],
      `these questions have no declared column. Add one to supabase/schema.sql ` +
      `and to COLUMN_FOR, or declare the answer private in rules.PRIVATE_ANSWER_KEYS: ${orphans.join(", ")}`,
    );
  });

  /* PM 2026-12-20: profiles.anchor_near had existed since the original
     2026-12-06 audit and NOTHING ever wrote it. The answer reached
     onboarding_answers as raw text and the column stayed null, so the one
     housing preference the Home screen reads - near, further is fine, or
     anywhere - was not queryable by anything.

     The test above is only half a ratchet: it checks a question HAS a
     column, never that anything fills it. This is the other half. */
  test("and something actually WRITES it - a declared column is not a null one", () => {
    const persist = readFileSync(
      resolve(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"), "utf8");
    const unwritten = Object.entries(COLUMN_FOR)
      .filter(([, { column }]) => !new RegExp(`^\\s*${column}:`, "m").test(persist))
      .map(([key, { column }]) => `${key} -> ${column}`);
    assert.deepEqual(unwritten, [],
      "these columns are declared and mapped but nothing in persist.ts sends a value "
      + `to them, so they stay null however the person answers: ${unwritten.join(", ")}`);
  });

  test("every declared column actually exists in the schema", () => {
    const missing: string[] = [];
    for (const [key, { table, column }] of Object.entries(COLUMN_FOR)) {
      const cols = table === "users" ? users : profiles;
      if (!cols.has(column)) missing.push(`${key} -> ${table}.${column}`);
    }
    assert.deepEqual(missing, [], `declared but absent from schema.sql: ${missing.join(", ")}`);
  });

  test("the private answers have no column anywhere (rule 3)", () => {
    for (const key of PRIVATE_ANSWER_KEYS) {
      assert.equal(users.has(key), false, `users.${key} must not exist`);
      assert.equal(profiles.has(key), false, `profiles.${key} must not exist`);
    }
  });

  test("each consent carries the moment it was given (rule 5)", () => {
    /* Rule 5: notifying locals, the calendar and a public summary each need
       an explicit yes, and one consent never implies another. A bare boolean
       cannot evidence an explicit yes, so each carries its own timestamp. */
    for (const c of ["open_to_people", "checkin_ok", "helper_role"]) {
      assert.ok(profiles.has(c), `profiles.${c} missing`);
      assert.ok(profiles.has(`${c}_at`), `profiles.${c}_at missing - a consent needs its moment`);
    }
  });

  test("the move reason is a code the database itself enforces", () => {
    /* The app's union is "job" | "transfer" | "study" | "other". The column
       is an enum of exactly those, so a chip's whole sentence cannot be
       stored by accident - the defect this replaced. */
    assert.match(SQL, /create type moved_reason_kind as enum \('job', 'transfer', 'study', 'other'\)/);
    assert.match(SQL, /add column if not exists moved_reason moved_reason_kind/);
  });

  test("the migration is re-runnable against the provisioned database", () => {
    /* schema.sql is run against a live database, so every column added
       after the fact must be guarded. */
    const guarded = [...SQL.matchAll(/add column if not exists ([a-z_]+)/g)];
    assert.ok(guarded.length > 0, "no add-column statements found");
    const unguarded = [...SQL.matchAll(/add column\s+(?!if not exists)([a-z_]+)/g)].map((m) => m[1]);
    assert.deepEqual(
      unguarded, [],
      `these add-column statements would fail on a second run: ${unguarded.join(", ")}`,
    );
  });
});

describe("the answer columns are MERGED into existing rows, not upserted", () => {
  /* The live defect of 2026-12-06, found the moment the columns went live:
     persistAnswerColumns upserted `users` and `profiles` carrying only the
     new columns, and BOTH 400'd with 23502 (not-null violation) on every
     write.
         users POST 400: Failing row contains (uuid, null, null, null, ...)
     PostgREST sends an upsert as INSERT ... ON CONFLICT DO UPDATE, and
     PostgreSQL validates NOT NULL on the proposed INSERT tuple BEFORE it
     resolves the conflict. So a partial upsert can never work on a table
     with NOT NULL columns - users.email, users.display_name,
     users.member_kind and profiles.summary_private are all NOT NULL - even
     though the row was already there.
     The fix is a PATCH. These tests read the source, because the failure is
     in which HTTP verb is used and no in-process test can see that. */
  const persistSrc = readFileSync(
    resolve(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"),
    "utf8",
  );
  const answerCols = /export async function persistAnswerColumns[\s\S]*?\n}/.exec(persistSrc)![0];

  test("it patches both tables and upserts neither", () => {
    assert.match(answerCols, /sbUpdate\("users", `id=eq\.\$\{uuid\}`/);
    assert.match(answerCols, /sbUpdate\("profiles", `user_id=eq\.\$\{uuid\}`/);
    assert.doesNotMatch(
      answerCols, /sbUpsert\(/,
      "an upsert here 400s on NOT NULL before the conflict is resolved",
    );
  });

  test("sbUpdate issues a PATCH, and says why it exists", () => {
    const sb = readFileSync(
      resolve(import.meta.dirname, "..", "..", "src", "frontend", "lib", "supabase.ts"),
      "utf8",
    );
    const fn = /export async function sbUpdate[\s\S]*?\n}/.exec(sb)![0];
    assert.match(fn, /request\("PATCH"/);
    assert.doesNotMatch(fn, /upsert/i);
  });
});
