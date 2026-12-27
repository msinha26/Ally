/* PM 2026-12-28: "the 'Select the area to stay' to-do appears by default
   whenever a user signs up, and when it is crossed out by the user and the
   user goes to any other tab and then comes back to this plan tab,
   SOMETIMES this to-do reappears."

   "Sometimes" is the tell - it depended on which lambda served the next
   request. Hydration merged plan steps INSERT-ONLY, so a process that
   already held the step discarded the database row:

     for (const s of steps) if (!d.planSteps.find(x => x.id === s.id)) push(s)

   Cross it out on one lambda, come back on another that still holds it as
   live, and the crossed-out item is back. The same skip is why Home could
   show "0 of 1" while the plan screen showed "1 of 1 done".

   Run: node --test --experimental-strip-types tests/unit/plan-step-merge.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { mergePersistedStep, mergePersistedSteps } from "../../src/frontend/lib/planMerge.ts";

const step = (over: Partial<{ id: string; status: string; removedAt: string | null; completedAt: string | null }> = {}) => ({
  id: "ps-area", status: "todo", removedAt: null as string | null, completedAt: null as string | null, ...over,
});

describe("THE REPORTED BUG: a crossed-out to-do stays crossed out", () => {
  test("this lambda thinks it is live; the database knows it was removed", () => {
    const mine = step();
    const theirs = step({ removedAt: "2026-12-28T10:00:00.000Z" });
    assert.equal(mergePersistedStep(mine, theirs).removedAt, "2026-12-28T10:00:00.000Z",
      "a removal the database saw must not be thrown away");
  });

  test("and it is not un-removed by a stale database row either", () => {
    const mine = step({ removedAt: "2026-12-28T10:00:00.000Z" });
    assert.equal(mergePersistedStep(mine, step()).removedAt, "2026-12-28T10:00:00.000Z");
  });

  test("when both saw it, the EARLIER moment is the true one", () => {
    const a = step({ removedAt: "2026-12-28T10:00:00.000Z" });
    const b = step({ removedAt: "2026-12-28T11:00:00.000Z" });
    assert.equal(mergePersistedStep(a, b).removedAt, "2026-12-28T10:00:00.000Z");
    assert.equal(mergePersistedStep(b, a).removedAt, "2026-12-28T10:00:00.000Z");
  });
});

describe("DONE IS FINAL, from whichever side saw it", () => {
  test("the database knows it is done; this process does not", () => {
    /* Home read 0 of 1 while the plan screen read 1 of 1 done. */
    const out = mergePersistedStep(step(), step({ status: "done", completedAt: "2026-12-28T09:00:00.000Z" }));
    assert.equal(out.status, "done");
    assert.equal(out.completedAt, "2026-12-28T09:00:00.000Z");
  });

  test("a stale 'todo' row can never un-finish it", () => {
    const mine = step({ status: "done", completedAt: "2026-12-28T09:00:00.000Z" });
    const out = mergePersistedStep(mine, step());
    assert.equal(out.status, "done", "setPlanStep refuses to move a step out of done; so must this");
    assert.equal(out.completedAt, "2026-12-28T09:00:00.000Z");
  });

  test("a step nobody finished stays as this process has it", () => {
    assert.equal(mergePersistedStep(step({ status: "skipped" }), step()).status, "skipped");
  });
});

describe("what is NOT merged, on purpose", () => {
  test("fields that move both ways keep the in-process value", () => {
    /* Without a per-row updated_at there is no honest way to tell which
       write came last. Keeping what the person is looking at beats
       inventing an answer. */
    const mine = { ...step(), renamedTitle: "Find a flat", position: 2 };
    const theirs = { ...step(), renamedTitle: "Select the area to stay", position: 0 };
    const out = mergePersistedStep(mine, theirs);
    assert.equal(out.renamedTitle, "Find a flat");
    assert.equal(out.position, 2);
  });
});

describe("merging a whole list", () => {
  const mine = [step({ id: "a" }), step({ id: "b", status: "done", completedAt: "2026-12-28T08:00:00.000Z" })];

  test("a step this process never saw is added", () => {
    const out = mergePersistedSteps(mine, [step({ id: "c" })]);
    assert.deepEqual(out.map((s) => s.id), ["a", "b", "c"]);
  });

  test("a step it HAS seen is corrected, not duplicated", () => {
    const out = mergePersistedSteps(mine, [step({ id: "a", removedAt: "2026-12-28T10:00:00.000Z" })]);
    assert.equal(out.length, 2, "no duplicate row");
    assert.equal(out.find((s) => s.id === "a")!.removedAt, "2026-12-28T10:00:00.000Z");
  });

  test("merging twice changes nothing - hydration runs on every request", () => {
    const theirs = [step({ id: "a", removedAt: "2026-12-28T10:00:00.000Z" }), step({ id: "c" })];
    const once = mergePersistedSteps(mine, theirs);
    assert.deepEqual(mergePersistedSteps(once, theirs), once);
  });

  test("nothing is resurrected: an empty database list leaves the plan alone", () => {
    assert.deepEqual(mergePersistedSteps(mine, []), mine);
  });
});

describe("hydration actually uses it", () => {
  test("the insert-only skip is gone from store.ts", () => {
    const STORE = readFileSync(
      new URL("../../src/frontend/lib/store.ts", import.meta.url), "utf8");
    assert.match(STORE, /d\.planSteps = mergePersistedSteps\(/);
    assert.ok(!/if \(!d\.planSteps\.find\(\(x\) => x\.id === s\.id\)\) d\.planSteps\.push/.test(STORE),
      "the skip that discarded the database row must be gone");
  });
});
