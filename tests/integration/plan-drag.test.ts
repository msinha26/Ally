/* PM 2026-12-16: "When any plan item is added, ensure that it can be
   dragged up to any of the sections and placed."

   Store: movePlanStepToGroup lands the item at the end of the target
   section, refuses unknown sections and other people's steps.
   UI: every plan section is a drop target; each row has a drag grip that
   arms the row's draggable and carries the step id.

   Run: node --test tests/integration/plan-drag.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const PLAN_DIR = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan");
const PAGE = readFileSync(join(PLAN_DIR, "page.tsx"), "utf8");
const ROW = readFileSync(join(PLAN_DIR, "PlanStepRow.tsx"), "utf8");
const SECTION = readFileSync(join(PLAN_DIR, "PlanSection.tsx"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `drag-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

function rowOf(stepId: string) {
  return store.planView().groups.flatMap((g) => g.steps.map((s) => ({ ...s, group: g.group })))
    .find((x) => x.id === stepId);
}

beforeEach(() => {
  store.resetStore();
  asNewcomer();
});

describe("a plan item can be moved to any section", () => {
  test("a custom step lands at the end of the dropped-on section", () => {
    const step = store.addCustomPlanStep("Learn a dance class nearby", null)!;
    assert.ok(step, "custom step added (defaults to leisure)");
    assert.equal(rowOf(step.id)?.group, "leisure");
    assert.equal(store.movePlanStepToGroup(step.id, "essentials"), true);
    const row = rowOf(step.id)!;
    assert.equal(row.group, "essentials", "the item is now in the target section");
    const inGroup = store.planView().groups.find((g) => g.group === "essentials")!.steps;
    assert.equal(inGroup.at(-1)!.id, step.id, "placed at the END of the section");
  });

  test("an unknown section or another person's step is refused", () => {
    const step = store.addCustomPlanStep("File taxes", null)!;
    assert.equal(store.movePlanStepToGroup(step.id, "not-a-section"), false);
    assert.equal(rowOf(step.id)?.group, "leisure", "unchanged");
    asNewcomer(); // second user
    assert.equal(store.movePlanStepToGroup(step.id, "home"), false, "cannot move another person's step");
  });

  test("dropping onto its own section is a no-op", () => {
    const step = store.addCustomPlanStep("Call the internet guy", null)!;
    assert.equal(store.movePlanStepToGroup(step.id, "leisure"), false);
  });
});

describe("the UI wires the drag", () => {
  test("every section renders as a drop target, in the plan's order", () => {
    assert.match(PAGE, /GROUP_ORDER\.map\(\(g\) => \(/);
    assert.match(PAGE, /<PlanSection/);
    assert.match(SECTION, /onDrop=\{drop\}/);
    assert.match(SECTION, /planMoveStepAction/);
    assert.match(SECTION, /e\.dataTransfer\.getData\("text\/plan-step"\)/);
    assert.match(SECTION, /Nothing here yet — drag an item here/,
      "an empty section is still a visible drop target");
  });

  test("each row has a drag grip that carries the step id", () => {
    assert.match(ROW, /onDragStart=\{\(e\) => \{/);
    assert.match(ROW, /e\.dataTransfer\.setData\("text\/plan-step", step\.id\)/);
    assert.match(ROW, /aria-label=\{`Drag \$\{step\.title\} to another section`\}/);
    assert.match(ROW, /onMouseDown=\{armDrag\}/);
  });

  test("the move action revalidates the plan", () => {
    const block = ACTIONS.split(/export async function /).find((b) => b.startsWith("planMoveStepAction"));
    assert.ok(block, "planMoveStepAction exists");
    assert.match(block!, /store\.movePlanStepToGroup\(stepId, group\)/);
    assert.match(block!, /revalidatePath\("\/plan"\)/);
  });
});
