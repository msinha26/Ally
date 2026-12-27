/* PM 2026-12-17: bookmarked items are SAVED in the database with the
   date-time of the click, and the bookmark SCREEN fetches them from the
   database. And every like / dislike / bookmark on a curation item
   persists - to pick_feedback / saved_picks, with the click's own time.
   Run: node --test tests/unit/bookmark-db.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const SUPABASE = read("src/frontend/lib/supabase.ts");
const PERSIST = read("src/frontend/lib/persist.ts");
const SCHEMA = read("supabase/schema.sql");
const STORE = read("src/frontend/lib/store.ts");
const PAGE = read("src/frontend/app/(app)/bookmarks/page.tsx");

test("a read path exists: sbSelect issues a GET and never throws", () => {
  assert.match(SUPABASE, /export async function sbSelect\(/);
  assert.match(SUPABASE, /method: "GET"/);
  assert.ok(/if \(!resolved\.on\) return \[\];/.test(SUPABASE), "mirror off answers an empty list");
  assert.match(SUPABASE, /catch[\s\S]{0,120}return \[\];/, "a failed read answers an empty list, never throws");
});

test("saved_picks carries the app's own pick id and the click's date-time", () => {
  assert.match(SCHEMA, /create table if not exists saved_picks \(/);
  assert.match(SCHEMA, /alter table saved_picks add column if not exists app_key text;/);
  /* An UPSERT since 2026-12-20: saved_picks is keyed (user_id, pick_id), so
     a second bookmark of the same pick was a 409 that the mirror swallowed.
     The row still stores the demo pick id AND the moment of the click. */
  assert.match(PERSIST, /await sbUpsert\("saved_picks", \[\{[\s\S]*?app_key: pick\.id,[\s\S]*?created_at: at,[\s\S]*?\}\], "user_id,pick_id"\)/,
    "the row stores the demo pick id AND the moment of the click, and re-bookmarking is not an error");
});

test("the bookmark screen reads bookmarks FROM the database, latest first", () => {
  assert.match(PERSIST, /export async function fetchSavedPicksFromDb\(userId: string\)/);
  assert.match(PERSIST, /sbSelect\(\s*"saved_picks",[\s\S]*?user_id=eq\.\$\{mirrorUuid\(userId\)\}[\s\S]*?order=created_at\.desc/);
  assert.match(PERSIST, /select=created_at,app_key,place_id,picks\(name,reason\)/, "name joined through picks, place_id read too");
  /* the page itself goes through the store merge, which fetches the DB */
  assert.match(PAGE, /await bookmarkRows\(\)/, "the bookmarks page awaits bookmarkRows()");
  assert.match(STORE, /export async function bookmarkRows\(\): Promise<BookmarkRow\[\]>/);
  assert.match(STORE, /await persist\.fetchSavedPicksFromDb\(currentUser\(\)\.id\)/,
    "bookmarkRows() fetches the saved_picks rows from the database");
  assert.match(STORE, /\.sort\(\(a, b\) => b\.at\.localeCompare\(a\.at\)\)/, "latest bookmark first");
});

test("like, dislike AND bookmark all persist with the click's own time", () => {
  /* every feedback action rides to pick_feedback; save/unsave additionally
     ride to saved_picks. One mirror task, timestamped at the click. */
  assert.match(STORE, /await persist\.persistPickFeedback\(uid, pickRow, action, reason, effOwning, at\)/);
  /* One writer for every press since 2026-12-20, un-presses included. */
  assert.match(STORE, /if \(action === "save"\) await persist\.persistSavedPick\(/);
  assert.match(STORE, /if \(action === "unsave"\) await persist\.persistUnsavedPick\(/);
  assert.match(PERSIST, /export async function persistPickFeedback\(/);
  assert.match(PERSIST, /sbInsert\("pick_feedback", \[{[\s\S]*?created_at: at/);
});

/* The journey itself, in-memory (the mirror is off under node --test, so
   bookmarkRows() must fall back to the store and still answer). */
beforeEach(() => {
  store.resetStore();
  const r = auth.createAccount({ email: "db-bm@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

test("bookmarkRows() answers with every bookmark, dated, latest first, and drops the un-saved one", async () => {
  store.recordFeedback("pk-a", "save", null);
  store.recordFeedback("pk-b", "save", null);
  store.recordFeedback("pk-c", "like", null);
  store.recordFeedback("pk-d", "dislike", null);
  let rows = await store.bookmarkRows();
  assert.equal(rows.length, 2, "only bookmarks on the bookmark screen");
  assert.ok(rows.every((r) => r.at && !Number.isNaN(Date.parse(r.at))), "each row carries the bookmark date-time");
  const times = rows.map((r) => Date.parse(r.at));
  assert.deepEqual(times, [...times].sort((a, b) => b - a), "latest bookmarked first");

  store.recordFeedback("pk-a", "unsave", null);
  rows = await store.bookmarkRows();
  assert.deepEqual(rows.map((r) => r.pickId), ["pk-b"], "un-bookmark auto-removes it from the bookmark screen");

  /* likes and dislikes persist in the ledger with their own times */
  const liked = store.db().feedback.filter((f) => f.action === "like");
  const disliked = store.db().feedback.filter((f) => f.action === "dislike");
  assert.equal(liked.length, 1);
  assert.equal(disliked.length, 1);
  assert.ok(liked[0].at && disliked[0].at, "like and dislike are stored with date-time");
});

test("bookmarks never show a raw pick id as the name; the unsave control says 'Bookmarked. Tap to unbookmark' (PM 2026-12-26)", () => {
  const storeSrc = readFileSync(join(ROOT, "src/frontend/lib/store.ts"), "utf8");
  assert.match(storeSrc, /const snap = db\(\)\.savedSnapshots\.find\(\(s2\) => s2\.pickId === id\);/,
    "snapshot name resolves the display name");
  assert.match(storeSrc, /const name = snap\?\.name && snap\.name !== id \? snap\.name : id;/);
  const page = readFileSync(join(ROOT, "src/frontend/app/(app)/bookmarks/BookmarksList.tsx"), "utf8");
  assert.ok(!page.includes("Remove the bookmark"), "no remove wording");
  assert.match(page, /title="Bookmarked\. Tap to unbookmark"/);
  assert.match(page, /aria-label=\{`Bookmarked\. Tap to unbookmark \$\{item\.name\}`\}/);
  assert.ok(!/title="Save"/.test(page), "no 'Save' hover text on the bookmark screen");
});

test("PM 2026-12-25: the bookmarks tab carries no Home back arrow (it is a tab, like Home)", () => {
  const bare = PAGE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.ok(!/className="back"/.test(bare), "no back link on the bookmarks page");
  assert.ok(!/← Home/.test(bare), "no ← Home link on the bookmarks page");
});

describe("PM 2026-12-27: a bookmark keeps the card's distance/minutes (no more 0 m on the bookmark screen)", () => {
  const SCHEMA = readFileSync(join(ROOT, "supabase", "schema.sql"), "utf8");
  const P = readFileSync(join(ROOT, "src/frontend/lib/persist.ts"), "utf8");
  const S = readFileSync(join(ROOT, "src/frontend/lib/store.ts"), "utf8");

  test("saved_picks carries distance_m / travel_time_s / travel_mode", () => {
    assert.match(SCHEMA, /alter table if exists saved_picks add column if not exists distance_m integer;/);
    assert.match(SCHEMA, /alter table if exists saved_picks add column if not exists travel_time_s integer;/);
    assert.match(SCHEMA, /alter table if exists saved_picks add column if not exists travel_mode text;/);
    assert.match(P, /distance_m: typeof pick\.distanceM === "number"/);
    assert.match(P, /travel_time_s: pick\.travelTimeS \?\? null/);
    assert.match(P, /select=created_at,app_key,place_id,distance_m,travel_time_s,travel_mode,picks\(name,reason\)/);
  });

  test("the in-memory snapshot captures them at save, hydrates them back, and savedPicks() uses them", () => {
    assert.match(S, /distanceM: pk\?\.distanceM \?\? null, travelTimeS: pk\?\.travelTimeS \?\? null/);
    assert.match(S, /distanceM: row\.distanceM \?\? null/);
    assert.match(S, /distanceM: s2\.distanceM \?\? 0, travelTimeS: s2\.travelTimeS \?\? null/);
    assert.ok(!/id: s2\.pickId, rank: i \+ 1, name: s2\.name, placeId: s2\.placeId, eventId: null,\s*\n\s*distanceM: 0,/.test(S),
      "the bookmark fallback no longer hardcodes distanceM: 0");
  });
});
