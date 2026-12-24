/* Regression coverage for the plan card's SAVE, end to end:

   1. SAVE persists the whole card - the edited title AND the done-by
      date - through the same path planTargetDateAction walks.
   2. SAVE collapses the card (the date form's onSubmit calls setOpen(false)).
   3. SAVE is ISOLATED: the form carries only its own stepId, the title is
      read only from this row's own input, and the store touches only the
      one step - saving "choose where to live" never changes the card
      below it.

   Run: node --test tests/integration/plan-save.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as seed from "../../src/frontend/lib/seed.ts";

const ROW = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `save-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

const steps = () => store.planView().groups.flatMap((g) => g.steps);
const byId = (id: string) => steps().find((s) => s.id === id)!;

beforeEach(() => {
  store.resetStore();
  asNewcomer();
});

describe("SAVE persists the whole card (title + date)", () => {
  test("the store path the action walks saves both fields on the one step", () => {
    const step = store.addCustomPlanStep("Choose where to live", null, "area")!;
    /* exactly what planTargetDateAction does with the posted form */
    const title = "Choose where to live - near the office";
    const date = seed.TODAY();
    if (title) store.renamePlanStep(step.id, title);
    store.setPlanTargetDate(step.id, date);

    assert.equal(byId(step.id).title, title, "the edited title is saved");
    assert.equal(byId(step.id).targetDate, date, "the done-by date is saved");
  });

  test("an empty posted title does not wipe the existing one", () => {
    const step = store.addCustomPlanStep("Choose where to live", null, "area")!;
    store.renamePlanStep(step.id, "");
    assert.equal(byId(step.id).title, "Choose where to live", "empty rename is ignored");
  });
});

describe("SAVE collapses the card", () => {
  test("the date form's onSubmit calls setOpen(false) after copying the title", () => {
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body,
      /onSubmit=\{\(e\) => \{[\s\S]*?h\.value = t\.value;[\s\S]*?setOpen\(false\);[\s\S]*?\}\}/,
      "Save submits the form AND collapses the row");
  });

  test("the collapse sits on the Save form only - the toggle and delete forms never collapse", () => {
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const toggleForm = /<form\s+action=\{\(fd\) => \{[\s\S]*?planStepAction\(fd\)[\s\S]*?<\/form>/.exec(body)?.[0] ?? "";
    const deleteForm = /<form\s+action=\{\(fd\) => \{[\s\S]*?planDeleteStepAction\(fd\)[\s\S]*?<\/form>/.exec(body)?.[0] ?? "";
    assert.ok(toggleForm && deleteForm);
    assert.ok(!/setOpen/.test(toggleForm), "marking done does not collapse the card");
    assert.ok(!/setOpen/.test(deleteForm), "deleting does not collapse via setOpen");
  });
});

describe("SAVE on one card never touches another", () => {
  test("the date form carries only its own stepId and reads only its own title input", () => {
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body, /<form\s+action=\{planTargetDateAction\}[\s\S]*?<input type="hidden" name="stepId" value=\{step\.id\} \/>/,
      "the Save form is scoped to this row's step id");
    assert.match(body, /document\.getElementById\(`title-\$\{step\.id\}`\)/,
      "the edited title is read from this row's own input only");
    assert.equal((body.match(/action=\{planTargetDateAction\}/g) ?? []).length, 1, "one Save form per row");
  });

  test("saving card A leaves card B's title, date and status exactly as they were", () => {
    const a = store.addCustomPlanStep("Choose where to live", null, "area")!;
    const b = store.addCustomPlanStep("Buy a bed", null, "home")!;
    const bDate = seed.TODAY();
    store.setPlanTargetDate(b.id, bDate);

    /* save on A: rename + new date, exactly as the action does */
    store.renamePlanStep(a.id, "Choose where to live - Koramangala");
    store.setPlanTargetDate(a.id, addDays(seed.TODAY(), 10));

    assert.equal(byId(a.id).title, "Choose where to live - Koramangala");
    assert.equal(byId(a.id).targetDate, addDays(seed.TODAY(), 10));
    assert.equal(byId(b.id).title, "Buy a bed", "B's title untouched");
    assert.equal(byId(b.id).targetDate, bDate, "B's date untouched");
    assert.equal(byId(b.id).status, "todo", "B's status untouched");
    assert.equal(byId(a.id).status, "todo", "A's status untouched by a save");
  });

  test("a save for an unknown stepId is a no-op on every card", () => {
    const a = store.addCustomPlanStep("Choose where to live", null, "area")!;
    store.renamePlanStep("step-does-not-exist", "hacked");
    store.setPlanTargetDate("step-does-not-exist", seed.TODAY());
    assert.equal(byId(a.id).title, "Choose where to live");
    assert.equal(byId(a.id).targetDate, null);
  });
});

describe("the server action saves through the scoped store calls only", () => {
  test("planTargetDateAction renames only when the title is non-empty and sets only that step's date", () => {
    const action = /export async function planTargetDateAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(action, "the action exists");
    assert.match(action, /if \(title\) store\.renamePlanStep\(stepId, title\);/);
    assert.match(action, /store\.setPlanTargetDate\(stepId, /);
    assert.ok(!/planSteps\.(map|forEach|filter)\(/.test(action), "the action never bulk-edits the plan");
  });
});

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
