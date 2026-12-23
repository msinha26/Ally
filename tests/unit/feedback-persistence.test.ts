/* Every like, dislike and bookmark, in the database, with the time the
   person pressed it - PM 2026-12-14: "Ensure that likes and dislikes to
   recommendation are saved in database with date time for the user", and
   PM 2026-12-20: "if user dislikes the previously liked recommendation, the
   latest action must be persisted in DB".
 
   The mirror swallows its own failures by design - a ledger write must never
   break a screen - so a payload the schema rejects is logged and lost, and
   the app looks entirely healthy while nothing arrives. Three ways that was
   happening:
 
     - the app's action vocabulary had drifted off the enum: `note` and
       `been_there` are not members, so those rows were rejected outright.
     - the SPEC schema carries a CHECK that a `not_for_me` row must give a
       reason, and the thumbs-down on a curation card posts none.
     - taking an answer back was a DELETE, so nothing recorded that the
       person had changed their mind - and after like -> dislike -> clear,
       the stale `like` was left as the only row, so the database said
       "liked" about an item they had cleared.
 
   PM 2026-12-20: "unbookmark and un-like or un-dislike must be persisted too
   in database along with bookmark, like and dislike." pick_feedback is now
   APPEND-ONLY: one row per press, un-presses included, and the person's
   current answer is the LATEST row for that (user, pick).
 
   Checked against BOTH schema files - supabase/schema.sql is what is
   applied, docs/specs is the spec, and they had already drifted apart once
   (the spec still lacked `unsave` months after the applied schema gained
   it). Every action the app can emit must be a member of both. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { feedbackActionForDb, feedbackReasonForDb } from "../../src/frontend/lib/persist.ts";

const root = join(import.meta.dirname, "..", "..");
const SCHEMA = readFileSync(join(root, "docs", "specs", "supabase-schema.sql"), "utf8");
const APPLIED = readFileSync(join(root, "supabase", "schema.sql"), "utf8");
const STORE = readFileSync(join(root, "src", "frontend", "lib", "store.ts"), "utf8");
const PERSIST = readFileSync(join(root, "src", "frontend", "lib", "persist.ts"), "utf8");

/** The enum, read from the schema rather than retyped. */
const ACTIONS = new Set(
  (/create type feedback_action\s+as enum \(([^)]*)\)/.exec(SCHEMA)?.[1] ?? "")
    .split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean),
);
/** The applied schema's own enum - a different type NAME, same job. */
const APPLIED_ACTIONS = new Set(
  (/create type pick_feedback_action as enum \(([\s\S]*?)\);/.exec(APPLIED)?.[1] ?? "")
    .split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean),
);

const REASONS = new Set(
  (/create type feedback_reason\s+as enum \(([^)]*)\)/.exec(SCHEMA)?.[1] ?? "")
    .split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean),
);

/* Everything the UI can post into feedbackAction / likeAction. */
const APP_ACTIONS = ["like", "not_for_me", "save", "unsave", "note", "been_there",
                     "unlike", "undislike"];

describe("the schema is readable and is what we think it is", () => {
  test("the enums parsed", () => {
    assert.ok(ACTIONS.size > 0 && REASONS.size > 0);
    assert.ok(ACTIONS.has("like") && ACTIONS.has("not_for_me") && ACTIONS.has("save"));
  });
  test("a not_for_me row must carry a reason", () => {
    assert.match(SCHEMA, /check \(action <> 'not_for_me' or reason is not null\)/,
      "this test exists because of that constraint");
  });
});

describe("no action is ever sent that the enum would reject", () => {
  for (const a of APP_ACTIONS) {
    test(`"${a}" maps to an enum member, or to nothing at all`, () => {
      const mapped = feedbackActionForDb(a);
      if (mapped === null) return;   // deliberately not a pick_feedback row
      assert.ok(ACTIONS.has(mapped),
        `"${a}" -> "${mapped}" is not in the spec's feedback_action`);
      assert.ok(APPLIED_ACTIONS.has(mapped),
        `"${a}" -> "${mapped}" is not in the APPLIED pick_feedback_action; ` +
        "the insert is rejected and the mirror swallows it");
    });
  }

  test("taking an answer back is an action of its own", () => {
    assert.equal(feedbackActionForDb("unlike"), "unlike");
    assert.equal(feedbackActionForDb("undislike"), "undislike");
    assert.equal(feedbackActionForDb("unsave"), "unsave");
  });

  test("the two that are not actions at all are skipped, not guessed at", () => {
    assert.equal(feedbackActionForDb("been_there"), "went", "the enum's word for it");
    assert.equal(feedbackActionForDb("note"), null, "a note is a COLUMN, not an action");
  });

  test("the ones the person actually presses are kept", () => {
    assert.equal(feedbackActionForDb("like"), "like");
    assert.equal(feedbackActionForDb("not_for_me"), "not_for_me");
    assert.equal(feedbackActionForDb("save"), "save");
  });

  test("both schema files carry every un- action", () => {
    for (const a of ["unlike", "undislike", "unsave"]) {
      assert.ok(APPLIED_ACTIONS.has(a), `the applied schema is missing '${a}'`);
      assert.ok(ACTIONS.has(a), `the spec schema is missing '${a}'`);
    }
  });

  test("an existing database is told how to catch up", () => {
    for (const a of ["unsave", "unlike", "undislike"]) {
      assert.ok(
        APPLIED.includes(`alter type pick_feedback_action add value if not exists '${a}'`),
        `no migration line for '${a}' - an existing database would reject it`);
    }
  });

  test("an action nobody planned for is skipped, never guessed at", () => {
    assert.equal(feedbackActionForDb("something_new"), null);
  });
});

describe("a dislike always satisfies the reason constraint", () => {
  test("a thumbs-down with no reason given still records one", () => {
    const r = feedbackReasonForDb("not_for_me", null);
    assert.notEqual(r, null, "a null reason makes the whole insert fail the CHECK");
    assert.ok(REASONS.has(r!), `"${r}" is not a feedback_reason`);
    assert.equal(r, "other", "'other' is the enum's own word for no reason given");
  });

  test("a reason the person did give is kept as given", () => {
    for (const given of ["too_far", "too_loud", "too_costly", "other"]) {
      assert.equal(feedbackReasonForDb("not_for_me", given), given);
    }
  });

  test("an unknown reason falls back inside the enum", () => {
    assert.equal(feedbackReasonForDb("not_for_me", "because I said so"), "other");
  });

  test("a like and a save still carry NO reason", () => {
    /* The old blanket expression turned every like's null into "other";
       that stays fixed - only not_for_me needs one. */
    assert.equal(feedbackReasonForDb("like", null), null);
    assert.equal(feedbackReasonForDb("save", null), null);
  });
});

describe("the ledger is append-only, and the latest row is the answer", () => {
  test("nothing deletes a feedback row any more", () => {
    assert.ok(!/persistPickFeedbackRemoval/.test(STORE),
      "a delete leaves no trace that the person ever changed their mind");
    assert.ok(!/persistPickFeedbackRemoval/.test(PERSIST),
      "the helper has no callers left and should not invite new ones");
    assert.ok(!/sbDelete\(\s*"pick_feedback"/.test(PERSIST),
      "the only pick_feedback delete left is the account purge, by user_id");
  });

  test("taking a like or a dislike back writes its own row", () => {
    assert.match(STORE, /mirrorFeedbackRow\(pickId, pk, placeId, "unlike", null, nowIso\(\)\)/);
    assert.match(STORE, /mirrorFeedbackRow\(pickId, pk, placeId, "undislike", null, nowIso\(\)\)/);
  });

  test("a press and an un-press go through the SAME writer", () => {
    /* They were written by different code, which is how one of them came to
       be a delete and the other an insert. */
    const calls = STORE.match(/mirrorFeedbackRow\(/g) ?? [];
    assert.ok(calls.length >= 4,
      `expected one definition and three call sites, found ${calls.length}`);
  });

  test("the index that answers 'what do they think now' exists", () => {
    assert.match(APPLIED,
      /create index if not exists pick_feedback_user_pick_idx\s*\n?\s*on pick_feedback \(user_id, pick_id, created_at desc\)/,
      "the latest-row read needs it, now that rows accumulate");
  });
});

describe("the time the person pressed it travels with every row", () => {
  test("pick_feedback carries the click time, not the write time", () => {
    assert.match(PERSIST, /\.\.\.\(at \? \{ created_at: at \} : \{\}\)/);
  });
  test("a bookmark carries it too", () => {
    const saved = /export async function persistSavedPick[\s\S]*?\n\}/.exec(PERSIST)?.[0] ?? "";
    assert.match(saved, /created_at: at/);
  });
  test("the store stamps it at the click, once, for all three", () => {
    assert.match(STORE, /const at = nowIso\(\);/);
  });
});

describe("bookmarking the same pick twice is not an error", () => {
  test("saved_picks is upserted on its primary key", () => {
    assert.match(SCHEMA, /create table saved_picks \([\s\S]*?primary key \(user_id, pick_id\)/,
      "the natural key the upsert must name");
    const saved = /export async function persistSavedPick[\s\S]*?\n\}/.exec(PERSIST)?.[0] ?? "";
    assert.match(saved, /sbUpsert\("saved_picks",[\s\S]*?"user_id,pick_id"\)/,
      "a plain insert is a 409 the second time, and the mirror swallows it");
  });
});
