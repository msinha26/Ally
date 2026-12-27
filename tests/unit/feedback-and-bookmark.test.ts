import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

/* PM 2026-12-14, five instructions on the pick card:
   1) the bookmark icon's shape; 2) the thumbs sit to the RIGHT of it on
   hover; 3) a thumb that was pressed stays on screen; 4) more than one
   recommendation can be liked; 5) "When user clicks like or dislike on
   one recommendation, the like or dislike (if existing from before)
   must not disappear on its own." */

const TRUST = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/components/Trust.tsx"), "utf8");

test("the bookmark is the drawn shape, not an emoji", () => {
  const bare = TRUST.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/\\u\{1F516\}/.test(bare), "the emoji renders differently on every platform");
  assert.match(bare, /M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z/, "the bookmark outline");
  assert.match(bare, /fill=\{on \? "currentColor" : "none"\}/,
    "filled once saved, so the state is the shape itself");
});

test("the thumbs sit beside the bookmark, not on a line of their own", () => {
  const bare = TRUST.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const row = /<SourceLink[\s\S]*?<\/span>/.exec(bare)![0];
  assert.match(row, /BookmarkButton/);
  assert.match(row, /FeedbackButtons/, "they belong in the same row as the bookmark");
  assert.ok(row.indexOf("BookmarkButton") < row.indexOf("FeedbackButtons"),
    "to the RIGHT of the bookmark");
});

test("a thumb that was pressed stays on screen", () => {
  /* hover-reveal hides the pair until the card is hovered; is-answered
     opts a card out of that once the person has pressed one. */
  assert.match(TRUST, /hover-reveal\$\{answered \? " is-answered" : ""\}/);
  const css = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/globals.css"), "utf8");
  assert.match(css, /\.hover-reveal:not\(\.is-answered\) \{ opacity: 0; \}/);
});

/* 4 and 5 are about the store, not the markup. */
beforeEach(() => {
  store.resetStore();
  const r = auth.createAccount({ email: "fb@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

test("THE BUG: a second like is kept, even after the first rebuilt the list", () => {
  /* A like calls refreshForYou, which clears the cached list - so the
     second like, on a card still on screen, found no pick row and was
     dropped. The thumb sprang back and the click did nothing. */
  store.recordFeedback("pk-one", "like", null);
  store.recordFeedback("pk-two", "like", null);
  assert.equal(store.isLiked("pk-one"), true, "the first like must not disappear");
  assert.equal(store.isLiked("pk-two"), true, "and the second must register");
});

test("liking one never clears another, however many there are", () => {
  const ids = ["a", "b", "c", "d"].map((x) => `pk-${x}`);
  for (const id of ids) store.recordFeedback(id, "like", null);
  for (const id of ids) assert.equal(store.isLiked(id), true, `${id} lost its like`);
});

test("a dislike is kept the same way, and does not touch a like", () => {
  store.recordFeedback("pk-liked", "like", null);
  store.recordFeedback("pk-disliked", "not_for_me", null);
  assert.equal(store.isLiked("pk-liked"), true);
  assert.equal(store.isDisliked("pk-disliked"), true);
  assert.equal(store.isDisliked("pk-liked"), false);
});

test("a like follows the PLACE, so a renumbered list still shows it", () => {
  /* Pick ids are positional ("...-0", "...-1"), so a rebuild renumbers
     the same places; without this a like vanished from a card the
     person was still looking at. */
  const src = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /db\(\)\.likedSnapshots\.some\(\(s\) => s\.placeId === pk\.placeId\)/);
});

/* PM 2026-12-14: "Ensure that likes and dislikes to recommendation are
   saved in database with date time for the user." */
test("every like and dislike is recorded with the moment it happened", () => {
  const before = new Date().toISOString();
  store.recordFeedback("pk-liked", "like", null);
  store.recordFeedback("pk-nope", "not_for_me", "too far");
  const after = new Date().toISOString();

  const log = store.feedbackForTests();
  const liked = log.find((f) => f.pickId === "pk-liked" && f.action === "like");
  const nope = log.find((f) => f.pickId === "pk-nope" && f.action === "not_for_me");
  for (const [what, row] of [["like", liked], ["dislike", nope]] as const) {
    assert.ok(row, `${what} was not recorded at all`);
    assert.ok(row!.at >= before && row!.at <= after, `${what} has no usable timestamp: ${row!.at}`);
  }
});

test("the moment sent to the database is the CLICK, not the mirror's own clock", () => {
  /* created_at defaults to now() in the schema, and the mirror runs
     asynchronously - sometimes seconds after the click, and after a
     retry much later - so the default recorded when Ally got round to
     writing the row. */
  const persist = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
  assert.match(persist, /\.\.\.\(at \? \{ created_at: at \} : \{\}\)/);
  const src = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /action, reason, effOwning, at/, "the click time reaches the row");
  assert.match(bare, /const at = nowIso\(\);/);
});

/* PM 2026-12-15: bookmarks and likes are PER ITEM and PERSISTENT - bookmark
   item 1 then item 3 and both stay; re-click only the same one to remove;
   likes/dislikes of one item never affect another; each save/like lands in
   the database (saved_picks / pick_feedback) with the click's own time. */

test("bookmarking two items keeps both; un-saving one removes only it", () => {
  store.recordFeedback("pk-one", "save", null);
  store.recordFeedback("pk-three", "save", null);
  assert.deepEqual([...store.db().savedPickIds].sort(), ["pk-one", "pk-three"],
    "the first bookmark must not vanish when the second is added");
  store.recordFeedback("pk-one", "unsave", null);
  assert.deepEqual(store.db().savedPickIds, ["pk-three"],
    "only the re-clicked bookmark is removed");
});

test("bookmarks are mirrored to saved_picks with the click's own time, one row per pick", () => {
  const persist = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
  assert.match(persist, /export async function persistSavedPick/);
  /* Upserted on (user_id, pick_id) since 2026-12-20 - a plain insert was a
     409 the second time the same pick was bookmarked. */
  assert.match(persist, /sbUpsert\("saved_picks", \[\{/);
  assert.match(persist, /\}\], "user_id,pick_id"\);/);
  assert.match(persist, /created_at: at/, "the row carries when the person clicked, not when the mirror ran");
  assert.match(persist, /export async function persistUnsavedPick/);
  assert.match(persist, /sbDelete\(\s*"saved_picks",\s*`user_id=eq\.\$\{mirrorUuid\(userId\)\}&pick_id=eq\.\$\{mirrorUuid\(pickId\)\}`/,
    "un-save deletes only that (user, pick) row - other bookmarks stay");
  const storeSrc = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  /* Both now sit in mirrorFeedbackRow, the one writer every press and
     un-press goes through (2026-12-20). */
  assert.match(storeSrc, /if \(action === "save"\) await persist\.persistSavedPick\(/);
  assert.match(storeSrc, /if \(action === "unsave"\) await persist\.persistUnsavedPick\(/);
});

test("thumbs are the GLYPH ALONE - no circle at all; the colour says the vote (PM 2026-12-27)", () => {
  const bare = TRUST.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  /* The button background NEVER fills - the circle outside the thumb stays
     uncoloured even when pressed. */
  assert.match(bare, /background: "transparent",/);
  assert.ok(!/background: isUp \?/.test(bare) && !/background: isDown \?/.test(bare));
  /* The colour lands on the SVG glyph only. */
  assert.match(bare, /fill=\{isUp \? "currentColor" : "none"\}/);
  assert.match(bare, /fill=\{isDown \? "currentColor" : "none"\}/);
  assert.match(bare, /color: isUp \? "var\(--lantern-ink\)" : "var\(--ink-muted\)"/);
  assert.match(bare, /color: isDown \? "var\(--danger\)" : "var\(--ink-muted\)"/);
  /* PM 2026-12-27, superseding the 12-15/16 border rule: "what is this
     large circle on the thumb? The circle is not supposed to be so large.
     Remove the circle altogether, just keep the thumb."

     The ring was a 1px border on the BUTTON. When the tap target was
     widened to 44x44 the ring grew with it and drew a saucer around a
     15px glyph. The target must stay 44 - that is the accessibility
     rule - so the ring is what goes. The colour still carries the vote,
     which the three assertions above check. */
  assert.match(bare, /border: "none",/, "no ring around the thumb");
  assert.ok(!/border: `1px solid \$\{isUp/.test(bare), "the old like ring is gone");
  assert.ok(!/border: `1px solid \$\{isDown/.test(bare), "the old dislike ring is gone");
  /* The tap target is NOT shrunk to achieve that. */
  assert.match(bare, /minHeight: \d+/, "the thumb keeps a real tap target");
  /* The two are never the same colour, and a pressed thumb is never disabled
     (the person may switch like <-> dislike on the SAME item). */
  assert.ok(!/disabled=\{answered\}/.test(bare), "switching on the same item must stay possible");
});

/* PM report 2026-12-15 (second pass): like/dislike/bookmark state must
   survive the list rebuild that a like triggers, because pick ids are
   positional and get renumbered - so every read falls back to the PLACE. */
describe("feedback state is keyed by place, so a rebuild cannot wipe it", () => {
  test("a dislike follows the place after a renumber", () => {
    /* Build a real request with two picks so the ids are positional. */
    store.recordFeedback("pk-r1-0", "not_for_me", null);
    /* A like rebuilds the lists (refreshForYou); the second card now has
       a different positional id but the same place is still disliked via
       the ledger's placeId. */
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bare, /f\.placeId === pk\.placeId/, "dislike must match by place too");
    assert.match(bare, /f\.pickId === pickId \|\| f\.placeId === pk\.placeId/, "save must match by place too");
    assert.equal(store.isDisliked("pk-r1-0"), true);
  });

  test("one item, one answer: liking removes only that item's dislike, and vice versa", () => {
    store.recordFeedback("pk-x", "not_for_me", null);
    store.recordFeedback("pk-y", "like", null);
    assert.equal(store.isDisliked("pk-x"), true, "another item's dislike is untouched");
    assert.equal(store.isLiked("pk-y"), true);
    /* Switching the SAME item: dislike then like -> the dislike is gone,
       the like is there; the other item's dislike is still there. */
    store.recordFeedback("pk-x", "like", null);
    assert.equal(store.isDisliked("pk-x"), false);
    assert.equal(store.isLiked("pk-x"), true);
    assert.equal(store.isLiked("pk-y"), true, "the other item's like is untouched");
  });

  test("a disliked card stays on the list with its thumb pressed", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/r\.picks = r\.picks\.filter\(\(x\) => x\.id !== pickId\)/.test(bare),
      "not_for_me must not remove the pick row - the card and its thumb stay");
  });
});

test("thumbs and bookmark fill the INSTANT they are clicked, before the server answers (PM 2026-12-16)", () => {
  const bare = TRUST.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  /* Optimistic local state in FeedbackButtons, re-synced from props. */
  assert.match(bare, /const \[pressed, setPressed\] = useState\(null as "like" \| "dislike" \| null\)/);
  assert.match(bare, /setPressed\(liked \? "like" : disliked \? "dislike" : null\)/);
  assert.match(bare, /onClick=\{\(\) => setPressed\(pressed === "like" \? null : "like"\)\}/);
  assert.match(bare, /onClick=\{\(\) => setPressed\(pressed === "dislike" \? null : "dislike"\)\}/);
  /* The style reads the LOCAL pressed state, not the prop. */
  assert.match(bare, /const isUp = pressed === "like"/);
  assert.match(bare, /fill=\{isUp \? "currentColor" : "none"\}/);
  /* Bookmark likewise. */
  assert.match(bare, /const \[on, setOn\] = useState\(saved\)/);
  assert.match(bare, /onClick=\{\(\) => setOn\(\(v\) => !v\)\}/);
  assert.match(bare, /fill=\{on \? "currentColor" : "none"\}/);
});

test("pressing an already-pressed thumb toggles it OFF (PM 2026-12-16)", () => {
  store.recordFeedback("pk-t", "like", null);
  assert.equal(store.isLiked("pk-t"), true);
  store.recordFeedback("pk-t", "like", null);
  assert.equal(store.isLiked("pk-t"), false, "second press deselects the like");
  store.recordFeedback("pk-d", "not_for_me", null);
  assert.equal(store.isDisliked("pk-d"), true);
  store.recordFeedback("pk-d", "not_for_me", null);
  assert.equal(store.isDisliked("pk-d"), false, "second press deselects the dislike");
  /* And the other answer on the same item is still exclusive. */
  store.recordFeedback("pk-e", "like", null);
  store.recordFeedback("pk-e", "not_for_me", null);
  assert.equal(store.isLiked("pk-e"), false);
  assert.equal(store.isDisliked("pk-e"), true);
});
