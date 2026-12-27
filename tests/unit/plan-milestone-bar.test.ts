/* PM report 2026-12-27: "When user deletes all the done to-do tasks, then
   the coloured portion of the top milestone sort of a line must be
   uncoloured immediately, right? ... It was working yesterday."

   It DID uncolour - late. The rows on the plan screen are optimistic, so a
   tap removes the row at once, but PlanHeader was a plain function of the
   SERVER's done/total/cats: the bar could not move until
   planDeleteStepAction had awaited its writes and revalidated /plan, /home
   and /reports - and that price is paid once PER deleted item. Rows gone,
   bar still lit.

   Each row now announces what it just did and withdraws it when its action
   settles. This is that arithmetic.

   Run: node --test --experimental-strip-types tests/unit/plan-milestone-bar.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { applyPendingProgress, segmentWidth } from "../../src/frontend/app/(app)/plan/progress.ts";

const cats = (...xs: Array<[string, number, number]>) =>
  xs.map(([group, done, total]) => ({ group, label: group, done, total }));

describe("the reported case: every done task deleted", () => {
  /* Two categories, two done tasks, both in housing - the state the bar
     was lit for. */
  const server = { done: 2, total: 4, cats: cats(["housing", 2, 3], ["home", 0, 1]) };

  test("the bar empties on the taps, not on the round trip", () => {
    const after = applyPendingProgress(server, [
      { group: "housing", done: -1, total: -1 },
      { group: "housing", done: -1, total: -1 },
    ]);
    assert.equal(after.done, 0, "nothing is done once the done ones are gone");
    assert.equal(after.total, 2);
    assert.equal(segmentWidth(after.cats[0]!), "0%", "the coloured portion must be gone");
  });

  test("and the category that never had any is untouched", () => {
    const after = applyPendingProgress(server, [{ group: "housing", done: -1, total: -1 }]);
    assert.deepEqual(after.cats[1], { group: "home", label: "home", done: 0, total: 1 });
  });
});

describe("deleting the two kinds of row", () => {
  const server = { done: 1, total: 3, cats: cats(["housing", 1, 3]) };

  test("a DONE row comes off both sides of 'x of y done'", () => {
    const after = applyPendingProgress(server, [{ group: "housing", done: -1, total: -1 }]);
    assert.equal(after.done, 0);
    assert.equal(after.total, 2);
  });

  test("a TO-DO row comes off the total only", () => {
    const after = applyPendingProgress(server, [{ group: "housing", done: 0, total: -1 }]);
    assert.equal(after.done, 1, "deleting something undone cannot undo something done");
    assert.equal(after.total, 2);
  });

  test("marking one done moves the count, not the total", () => {
    const after = applyPendingProgress(server, [{ group: "housing", done: 1, total: 0 }]);
    assert.equal(after.done, 2);
    assert.equal(after.total, 3);
  });
});

describe("a person can never be shown a nonsense count", () => {
  test("never negative, however many taps are in flight", () => {
    const server = { done: 1, total: 1, cats: cats(["housing", 1, 1]) };
    const after = applyPendingProgress(server, [
      { group: "housing", done: -1, total: -1 },
      { group: "housing", done: -1, total: -1 },
      { group: "housing", done: -1, total: -1 },
    ]);
    assert.equal(after.done, 0);
    assert.equal(after.total, 0);
    assert.equal(after.cats[0]!.done, 0);
    assert.equal(after.cats[0]!.total, 0);
  });

  test("done never exceeds total", () => {
    const server = { done: 1, total: 2, cats: cats(["housing", 1, 2]) };
    const after = applyPendingProgress(server, [
      { group: "housing", done: 1, total: -1 },
      { group: "housing", done: 1, total: -1 },
    ]);
    assert.ok(after.done <= after.total, `${after.done} of ${after.total} is not sayable`);
    assert.ok(after.cats[0]!.done <= after.cats[0]!.total);
  });

  test("an empty category is empty, never full - 0 of 0 is not 'all done'", () => {
    assert.equal(segmentWidth({ done: 0, total: 0 }), "0%");
  });

  test("nothing pending leaves the server's own numbers exactly as they are", () => {
    const server = { done: 2, total: 5, cats: cats(["housing", 2, 5]) };
    assert.deepEqual(applyPendingProgress(server, []), server);
  });
});

describe("the wiring that makes it optimistic at all", () => {
  const ROW = readFileSync(
    new URL("../../src/frontend/app/(app)/plan/PlanStepRow.tsx", import.meta.url), "utf8");
  const HEAD = readFileSync(
    new URL("../../src/frontend/app/(app)/plan/PlanHeader.tsx", import.meta.url), "utf8");

  test("the bar renders the pending-adjusted numbers, never the raw props", () => {
    assert.match(HEAD, /applyPendingProgress\(\{ done, total, cats \}, pending\.values\(\)\)/);
    assert.doesNotMatch(HEAD, /\{done\} of \{total\} done/,
      "the count must come through the pending sum");
  });

  test("a row withdraws its guess when the action settles, pass or fail", () => {
    /* Without the finally, a failed delete leaves the bar permanently
       wrong while the row itself comes back. */
    const releases = ROW.match(/finally \{ releaseProgress\(id\); \}/g) ?? [];
    assert.equal(releases.length, 2, "both the done toggle and the x must release");
  });

  test("deleting a done row takes one off both counts", () => {
    assert.match(ROW, /signalProgress\(isDone \? -1 : 0, -1\)/);
  });
});
