/* PM 2026-12-13, three requests about the recommendation card.

   "Add Bookmark option (icon only like save in Twitter) next to Add to
   Rythm. When user clicks it, the item must be displayed in the save
   section in the Rythm screen. Rename Rythm to Rythm & Bookmark. An item
   which was bookmarked earlier or Added to Rythm earlier will appear as
   'Added to Rythm' and Bookmark icon highlighted. Provide option to user
   to cross out or delete the recommended item. cross out can be at top
   right"

   "An item which was once crossed out will never be displayed to user in
   recommened curation again"

   "Move 'Add to Rythm' next to source so that the empty gap is removed.
   On hover the thumbs up or down should be shown in a non conflicting way
   below at the right side of Add to Rythm" */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const TRUST = readFileSync(join(F, "components/Trust.tsx"), "utf8");
const STORE = readFileSync(join(F, "lib/store.ts"), "utf8");
const NAV = readFileSync(join(F, "components/Nav.tsx"), "utf8");
const RHYTHM = readFileSync(join(F, "app/(app)/rhythm/page.tsx"), "utf8");

describe("crossing a recommendation out, for good", () => {
  test("it is remembered by PLACE, not by pick", () => {
    store.resetStore();
    store.hidePlace("pl-loud-bar");
    assert.equal(store.isHiddenPlace("pl-loud-bar"), true);
    assert.equal(store.isHiddenPlace("pl-something-else"), false);
    /* A pick id is rebuilt every time the list is, so hiding one would
       hide nothing tomorrow. */
    assert.match(STORE, /hiddenPlaceIds: string\[\];/);
  });

  test("the curation filters it out, as a HARD filter", () => {
    const build = STORE.slice(STORE.indexOf("async function buildPicksAsync"));
    assert.ok(build.includes("const hidden = new Set(db().hiddenPlaceIds);"));
    assert.ok(build.includes("candidates.filter((c) => !hidden.has(c.id))"));
    /* Beside the absolute-nos filter and before the ranker: a thing the
       person decided is not a preference to be weighed (R-13). */
    assert.ok(build.indexOf("hiddenPlaceIds") < build.indexOf("rankPicks("),
      "it must never reach the model as something to weigh");
  });

  test("crossing out twice does not double-record it", () => {
    store.resetStore();
    store.hidePlace("pl-a");
    store.hidePlace("pl-a");
    assert.equal(store.db().hiddenPlaceIds.filter((x) => x === "pl-a").length, 1);
  });

  test("an empty id is harmless", () => {
    store.resetStore();
    store.hidePlace("");
    assert.deepEqual(store.db().hiddenPlaceIds, []);
  });

  test("the cross-out sits top right, and outside the link", () => {
    assert.ok(TRUST.includes("export function CrossOutButton"));
    assert.ok(TRUST.includes('position: "absolute", top: 6, right: 8'));
    const card = TRUST.slice(TRUST.indexOf("export function PickCard"));
    assert.ok(card.indexOf("<CrossOutButton") < card.indexOf("<Link href={href}"),
      "a form cannot sit inside an anchor, and this must not navigate");
  });
});

describe("the bookmark", () => {
  test("saving and un-saving are both possible", () => {
    store.resetStore();
    store.recordFeedback("pk-1", "save", null);
    assert.ok(store.db().savedPickIds.includes("pk-1"));
    store.recordFeedback("pk-1", "unsave", null);
    assert.ok(!store.db().savedPickIds.includes("pk-1"), "a bookmark can be taken back");
  });

  test("it is the SAVE that already fed the rhythm screen's saved section", () => {
    assert.match(RHYTHM, /savedPicks/, "the section was always there; the icon is new");
    assert.ok(TRUST.includes("export function BookmarkButton"));
    assert.ok(TRUST.includes('name="action" value={saved ? "unsave" : "save"}'));
  });

  test("it stays highlighted once set", () => {
    const at = TRUST.indexOf("export function BookmarkButton");
    const block = TRUST.slice(at, at + 1400);
    assert.ok(/aria-pressed={saved}/.test(block));
    assert.ok(/saved \? "var\(--lantern-ink\)"/.test(block), "filled when saved");
  });
});

describe("what an item already added looks like", () => {
  test("the control reports instead of inviting", () => {
    assert.ok(TRUST.includes("Added to rhythm"));
    assert.ok(TRUST.includes("inRhythm?: boolean;"), "the card is told");
    assert.ok(TRUST.includes("inRhythm={Boolean(inRhythm)}"));
  });

  test("already-in is decided by the PLACE, in one shared reader", () => {
    assert.match(STORE, /export function isInRhythm\(placeId: string\): boolean/);
    const home = readFileSync(join(F, "app/(app)/home/page.tsx"), "utf8");
    assert.ok(home.includes("inRhythm={isInRhythm("), "Home and Rhythm must agree");
  });
});

describe("the screen is renamed, and the row is tidied", () => {
  test("Rhythm & Bookmark, in the nav and on the page", () => {
    assert.ok(NAV.includes('label: "Rhythm & Bookmark"'));
    assert.match(RHYTHM, /Your rhythm &amp; bookmarks/);
  });

  test("the source and the actions share one row, thumbs on their own beneath", () => {
    const card = TRUST.slice(TRUST.indexOf("export function PickCard"));
    const row = card.indexOf("<SourceLink source={source} />");
    const actions = card.indexOf("<BookmarkButton", row);
    const thumbs = card.indexOf("<FeedbackButtons", row);
    assert.ok(actions > row && thumbs > actions,
      "source, then saving and scheduling, then the thumbs below them");
    assert.ok(card.slice(row, thumbs).includes('marginLeft: "auto"'),
      "the actions sit right, so there is no gap stretched between them");
    assert.ok(card.slice(thumbs - 200, thumbs).includes('justifyContent: "flex-end"'),
      "and the thumbs are right-aligned underneath");
  });
});
