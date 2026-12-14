import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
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
  assert.match(bare, /fill=\{saved \? "currentColor" : "none"\}/,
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
