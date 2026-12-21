/* A "done by" date on a plan card is the person's own target: it can never
   be in the past and never more than six months out. The date input carries
   min/max so the calendar refuses those days; the store enforces the same
   range so a posted form cannot sneak one in.

   Run: node --test tests/unit/plan-target-date-range.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as seed from "../../src/frontend/lib/seed.ts";

const ROW = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"), "utf8");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `range-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

function addMonthsIso(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

beforeEach(() => {
  store.resetStore();
  asNewcomer();
});

describe("the store enforces the done-by window", () => {
  test("today and six months out are accepted; past and beyond six months are refused", () => {
    const step = store.addCustomPlanStep("File the paperwork", null, "formalities")!;
    const today = seed.TODAY();
    const max = addMonthsIso(today, 6);
    const inBetween = addMonthsIso(today, 3);

    store.setPlanTargetDate(step.id, today);
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, today, "today is allowed");

    store.setPlanTargetDate(step.id, max);
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, max, "exactly six months out is allowed");

    store.setPlanTargetDate(step.id, inBetween);
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, inBetween, "a date inside the window is allowed");

    const afterMax = addMonthsIso(max, 1);
    store.setPlanTargetDate(step.id, afterMax);
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, inBetween,
      "more than six months out is refused - the previous date stands");

    store.setPlanTargetDate(step.id, "2020-01-01");
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, inBetween,
      "a past date is refused - the previous date stands");

    store.setPlanTargetDate(step.id, "");
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.id === step.id)?.targetDate, null, "empty still clears the date");
  });
});

describe("the date input carries the same window", () => {
  test("the input has min and max from the computed window", () => {
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body, /name="targetDate" type="date"[^/]*min=\{minDate\} max=\{maxDate\}/,
      "min and max bound the picker to today .. today+6 months");
    assert.match(body, /function dateWindow\(\)/);
    assert.match(body, /max\.setMonth\(max\.getMonth\(\) \+ 6\)/);
  });

  test("Save sends the edited title with the date, so the whole card saves", () => {
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body, /<input type="hidden" name="title"/, "the date form carries the title");
    assert.match(body, /id=\{`title-\$\{step\.id\}`\}/, "the inline title editor is findable by id");
    assert.match(body, /onSubmit=\{\(e\) => \{[\s\S]*?h\.value = t\.value;/, "on submit the edited title is copied into the form");
  });
});
