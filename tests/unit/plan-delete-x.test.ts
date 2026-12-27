/* PM rule 2026-12-09, verbatim: "Show a small 'x' clicking which user can
   delete the suggested to do item." (screenshot: the plan's ESSENTIAL
   STORES AND MEDICAL section with its suggested to do items, each row
   offering only the status on the right and no way to remove one).

   Every to do row now carries a small x at its right edge: one tap and
   the item is deleted from the person's plan. The delete is FOR THIS
   PERSON ONLY - the checked-content template stays for everyone else -
   and it is a SOFT removal: the row keeps existing behind the scenes
   (so provisioning never re-seeds a plan the person has trimmed) but is
   never shown again. The Done and Skip buttons, the target-date form,
   the Source line and the rest of the card are untouched. */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const ROW = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"),
  "utf8");
const ACTIONS = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");
const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

let me: ReturnType<typeof auth.createAccount>;

beforeEach(() => {
  store.resetStore();
  me = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(me.token);
  store.setActingUser(me.account.userId);
});

const allSteps = () => store.planView().groups.flatMap((g) => g.steps);

describe("the small x on the row (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim at the changed site", () => {
    assert.match(ROW, /PM rule 2026-12-09, verbatim: "Show a small 'x' clicking which\s+user can delete the suggested to do item\."/);
  });

  test("the row carries a small x button that posts the delete", () => {
    const body = stripComments(ROW);
    /* 2026-12-27: the action is ASYNC now - it still applies the change
       optimistically and still posts inside startTransition, but it also
       tells PlanHeader what it just did and withdraws that in a finally,
       so the milestone bar moves on the tap instead of waiting for the
       round trip. Asserted as "posted inside the transition" rather than
       as one exact spelling. */
      assert.match(body, /startTransition\(async \(\) => \{\s*\n?\s*try \{ await planDeleteStepAction\(fd\); \} finally \{ releaseProgress\(id\); \}/, "delete posts via the action in a transition (optimistic, PM 2026-12-24)");
    assert.match(body, /aria-label=\{`Delete \$\{step\.title\}`\}/);
    assert.match(body, /title="Remove this to do"/);
    assert.match(body, /✕/);
  });

  test("the x is its own button outside the toggle, and the toggle still expands the card", () => {
    const body = stripComments(ROW);
    assert.match(body, /aria-expanded=\{open\}/, "the expand toggle is still there");
    assert.ok(body.indexOf("planDeleteStepAction(fd)") > body.indexOf('style={{ display: "flex", alignItems: "stretch" }}'),
      "the x form sits outside the toggle button, not nested in it");
  });

  test("the Done and Skip buttons, the date form and the Source line are untouched", () => {
    const body = stripComments(ROW);
    assert.match(body, /planStepAction/);
    assert.match(body, /planTargetDateAction/);
    assert.match(body, /Done by \(optional\)/);
    assert.ok(!/Source: \{step\.source\.name\}/.test(body), "the generic source line is removed from to-do items (PM 2026-12-17)");
  });
});

describe("the delete itself, in the store", () => {
  test("one tap removes the item from the plan and the progress total", () => {
    const before = allSteps();
    const totalBefore = store.planView().progress.total;
    assert.ok(before.length > 0, "the plan has suggested to do items");
    assert.equal(store.removePlanStep(before[0].id), true);
    const after = allSteps();
    assert.ok(!after.some((s) => s.id === before[0].id), "the item is gone");
    assert.equal(store.planView().progress.total, totalBefore - 1);
  });

  test("a suggested item deleted by one person is not deleted for anyone else", () => {
    const mine = allSteps()[0];
    const other = auth.createAccount({ email: "other@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(other.token);
    store.setActingUser(other.account.userId);
    assert.equal(store.removePlanStep(mine.id), false, "another user's step is not theirs to delete");
    store.setActingUser(me.account.userId);
    assert.ok(allSteps().some((s) => s.id === mine.id), "mine is untouched");
    assert.equal(store.removePlanStep(mine.id), true);
  });

  test("deleting every item leaves an empty plan that does not resurrect", () => {
    for (const s of allSteps()) store.removePlanStep(s.id);
    assert.equal(allSteps().length, 0, "the plan is empty");
    assert.equal(store.planView().progress.total, 0);
    /* Provisioning is idempotent and runs its re-seed check on "the user
       has no plan rows"; the soft-removed rows still exist, so a trimmed
       plan is never re-seeded. */
    store.provisionUser(me.account.userId, "you@example.in");
    assert.equal(allSteps().length, 0, "nothing comes back");
  });

  test("an unknown id deletes nothing", () => {
    const total = store.planView().progress.total;
    assert.equal(store.removePlanStep("ps-nope"), false);
    assert.equal(store.planView().progress.total, total);
  });
});

describe("the action and the store pin the shape", () => {
  test("the action deletes through the store and refreshes the plan and home", () => {
    assert.match(ACTIONS, /export async function planDeleteStepAction/);
    assert.match(ACTIONS, /store\.removePlanStep\(stepId\);/);
    assert.match(ACTIONS, /revalidatePath\("\/plan"\);\s*\n\s*revalidatePath\("\/home"\);/);
  });

  test("the store soft-removes: the view filters the flag, the row keeps its owner", () => {
    assert.match(STORE, /s\.userId === actingUserId\(\) && !s\.removedAt/);
    assert.match(STORE, /s\.removedAt = nowIso\(\);/);
    assert.match(STORE, /x\.userId === actingUserId\(\)/, "ownership is checked before a delete");
  });
});
