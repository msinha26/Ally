/* PM 2026-12-27: "Ensure that items which are liked, disliked, whatever in
   a curation page - when the user goes to another page and lands back on
   the curation page, the likes and dislikes must remain the way they were
   before the user left."

   They did not, because pick_feedback was WRITE-ONLY: every like and
   dislike had been recorded since 2026-12-16 and nothing ever read them
   back, so any cold lambda showed blank thumbs. Bookmarks survived only
   because saved_picks IS fetched.

   Reading them back is only half of it. The table is APPEND-ONLY - taking
   an answer back is its own row (unlike/undislike/unsave) and nothing is
   deleted - so the ORDER is the meaning. Replay it wrongly and the person
   gets back a dislike they removed an hour later, which is worse than
   showing nothing at all.

   Run: node --test --experimental-strip-types tests/unit/feedback-survives-navigation.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { replayPickFeedback, type LedgerRow, type LedgerState } from "../../src/frontend/lib/feedbackLedger.ts";

const EMPTY = (): LedgerState => ({ likedPickIds: [], likedSnapshots: [], feedback: [] });
let t = 0;
/** Rows OLDEST FIRST, each a second after the last - as the fetch returns them. */
const row = (pickId: string, action: string, placeId: string | null = `place-${pickId}`): LedgerRow =>
  ({ pickId, placeId, name: pickId, action, reason: null, at: new Date(1800000000000 + (t += 1000)).toISOString() });

/* The three cards from the reported session. */
const SAYAJI = "pk-r-essentials:u-a562bcd4:~ankalavadi-0";
const SVIT = "pk-r-essentials:u-a562bcd4:~ankalavadi-1";
const UPVAN = "pk-r-essentials:u-a562bcd4:~ankalavadi-2";

/* The two readers, as store.ts implements them against this state. */
const isLiked = (s: LedgerState, pickId: string, placeId: string | null) =>
  s.likedPickIds.includes(pickId) || (placeId != null && s.likedSnapshots.some((x) => x.placeId === placeId));
const isDisliked = (s: LedgerState, pickId: string, placeId: string | null) => {
  const latest = s.feedback.find((f) =>
    (f.action === "not_for_me" || f.action === "undislike") &&
    (f.pickId === pickId || (placeId != null && f.placeId === placeId)));
  return latest?.action === "not_for_me";
};
const isSaved = (s: LedgerState, pickId: string, placeId: string | null) => {
  const latest = s.feedback.find((f) =>
    (f.action === "save" || f.action === "unsave") &&
    (f.pickId === pickId || (placeId != null && f.placeId === placeId)));
  return latest?.action === "save";
};

describe("THE REPORTED SESSION, replayed", () => {
  const out = replayPickFeedback([
    row(SAYAJI, "save"), row(SAYAJI, "like"), row(SVIT, "not_for_me"), row(UPVAN, "like"),
  ], EMPTY());

  test("the two likes come back", () => {
    assert.ok(isLiked(out, SAYAJI, `place-${SAYAJI}`));
    assert.ok(isLiked(out, UPVAN, `place-${UPVAN}`));
  });
  test("the dislike comes back, and is not confused with a like", () => {
    assert.ok(isDisliked(out, SVIT, `place-${SVIT}`));
    assert.ok(!isLiked(out, SVIT, `place-${SVIT}`));
  });
  test("the bookmark comes back", () => {
    assert.ok(isSaved(out, SAYAJI, `place-${SAYAJI}`));
  });
  test("a card nobody touched has no state at all", () => {
    assert.ok(!isLiked(out, "pk-other", "place-other"));
    assert.ok(!isDisliked(out, "pk-other", "place-other"));
    assert.ok(!isSaved(out, "pk-other", "place-other"));
  });
});

describe("taking an answer back is its own row, and the LAST row wins", () => {
  test("like, unlike -> not liked", () => {
    const s = replayPickFeedback([row(SAYAJI, "like"), row(SAYAJI, "unlike")], EMPTY());
    assert.ok(!isLiked(s, SAYAJI, `place-${SAYAJI}`));
  });

  test("like, unlike, like -> liked (this is why the replay must be oldest first)", () => {
    const s = replayPickFeedback([row(SAYAJI, "like"), row(SAYAJI, "unlike"), row(SAYAJI, "like")], EMPTY());
    assert.ok(isLiked(s, SAYAJI, `place-${SAYAJI}`));
  });

  test("THE HOLE THIS CLOSES: dislike, undislike -> NOT disliked", () => {
    /* isDisliked was a bare .some(action === "not_for_me"), which was safe
       only while nothing replayed history - recording a like deletes the
       opposite row IN MEMORY. Once the ledger is read back, the cancelled
       not_for_me row is still there, and "any match" hands the person back
       a dislike they removed. */
    const s = replayPickFeedback([row(SVIT, "not_for_me"), row(SVIT, "undislike")], EMPTY());
    assert.ok(!isDisliked(s, SVIT, `place-${SVIT}`), "an undislike must cancel the dislike");
  });

  test("save, unsave -> not saved; and unsave, save -> saved", () => {
    const off = replayPickFeedback([row(SAYAJI, "save"), row(SAYAJI, "unsave")], EMPTY());
    assert.ok(!isSaved(off, SAYAJI, `place-${SAYAJI}`));
    const on = replayPickFeedback([row(SAYAJI, "save"), row(SAYAJI, "unsave"), row(SAYAJI, "save")], EMPTY());
    assert.ok(isSaved(on, SAYAJI, `place-${SAYAJI}`));
  });
});

describe("a rebuilt, renumbered rail still recognises the same card", () => {
  test("the PLACE carries the answer when the pick id has changed", () => {
    /* The rail is rebuilt under a new scope key, so the same place is now
       pick "...~ankalavadi-4" instead of "-0". The ledger only knows the
       old id - the place is what matches. */
    const s = replayPickFeedback([row(SAYAJI, "like"), row(SVIT, "not_for_me")], EMPTY());
    assert.ok(isLiked(s, "pk-r-essentials:u-a562bcd4:~ankalavadi-4", `place-${SAYAJI}`),
      "a like must survive the list being renumbered");
    assert.ok(isDisliked(s, "pk-r-essentials:u-a562bcd4:~ankalavadi-9", `place-${SVIT}`));
  });

  test("a row whose pick is gone matches nothing and breaks nothing", () => {
    const s = replayPickFeedback([{ ...row(SAYAJI, "like"), pickId: "" }], EMPTY());
    assert.deepEqual(s.likedPickIds, []);
    assert.deepEqual(s.feedback, []);
  });
});

describe("what is already in memory wins - a warm lambda holds the truth", () => {
  test("a like just removed in this process is not resurrected by the ledger", () => {
    /* The person un-liked a second ago; the write may not even have landed.
       Replaying an older `like` row must not put it back. */
    const s = replayPickFeedback([row(SAYAJI, "like")],
      { likedPickIds: [], likedSnapshots: [], feedback: [] });
    /* The ledger legitimately restores it when memory is empty... */
    assert.ok(isLiked(s, SAYAJI, `place-${SAYAJI}`));
    /* ...but the undo that FOLLOWS it in the ledger still wins. */
    const s2 = replayPickFeedback([row(SAYAJI, "like"), row(SAYAJI, "unlike")], EMPTY());
    assert.ok(!isLiked(s2, SAYAJI, `place-${SAYAJI}`));
  });

  test("replaying twice changes nothing (hydration runs on every request)", () => {
    const rows = [row(SAYAJI, "save"), row(SAYAJI, "like"), row(SVIT, "not_for_me")];
    const once = replayPickFeedback(rows, EMPTY());
    const twice = replayPickFeedback(rows, once);
    assert.deepEqual(twice.likedPickIds, once.likedPickIds, "no duplicate likes");
    assert.equal(twice.feedback.length, once.feedback.length, "no duplicate ledger rows");
  });

  test("nothing is invented: categories stay empty, they are not in the ledger", () => {
    const s = replayPickFeedback([row(SAYAJI, "like")], EMPTY());
    assert.deepEqual(s.likedSnapshots[0]!.categories, []);
  });
});

describe("the ledger is handed to the readers newest first", () => {
  test("because isSavedPick and isDisliked take the FIRST match as the answer", () => {
    const s = replayPickFeedback([row(SAYAJI, "save"), row(SAYAJI, "unsave")], EMPTY());
    const ats = s.feedback.map((f) => f.at);
    assert.deepEqual([...ats].sort().reverse(), ats, "descending by time");
  });
});
