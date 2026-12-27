/* The plan screen revamp: the milestone bar at the top is gone, every
   category section sits on one screen, and each row is a slider (done /
   not done), a rename, its own dates, and a small x. The reports tab's
   "x of y done" is read straight off this plan, so it re-renders whenever
   a plan step changes.

   Run: node --test tests/unit/plan-revamp.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const PLAN_DIR = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan");
const PAGE = readFileSync(join(PLAN_DIR, "page.tsx"), "utf8");
const ROW = readFileSync(join(PLAN_DIR, "PlanStepRow.tsx"), "utf8");
const ACTIONS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "actions.ts"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\/[^\n]*/g, "");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `revamp-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

function firstStep() {
  const view = store.planView();
  const s = view.groups.flatMap((g) => g.steps)[0];
  assert.ok(s, "the plan has a first step");
  return s;
}

/* A step that stays in the view no matter its status (marking the housing
   step done reveals a place and hides that step itself, so tests that
   toggle status use the person's own custom step). */
function stableStep() {
  const step = store.addCustomPlanStep("Learn a dance class nearby", null);
  assert.ok(step, "custom step added");
  return store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === step.id)!;
}

beforeEach(() => {
  store.resetForTests?.();
  asNewcomer();
});

describe("the milestone bar is gone; every category section is on one screen", () => {
  test("the page no longer renders PlanSections or a pct pill", () => {
    const body = stripComments(PAGE);
    assert.ok(!/PlanSections|MilestoneBar|pill-accent/.test(body), "no milestone navigation or percentage pill");
    assert.ok(!existsSync(join(PLAN_DIR, "PlanSections.tsx")), "PlanSections.tsx is deleted");
    assert.ok(!existsSync(join(PLAN_DIR, "MilestoneBar.tsx")), "MilestoneBar.tsx is deleted");
  });

  test("all groups render stacked, each with its label and rows", () => {
    const body = stripComments(PAGE);
    /* PM 2026-12-16: every section renders through PlanSection (a drop
       target), in the plan's own order, empty ones included. */
    assert.match(body, /\{GROUP_ORDER\.map\(\(g\) => \(\s*<PlanSection/);
    assert.match(body, /label=\{GROUP_LABEL\[g\] \?\? g\}/);
    assert.match(body, /steps=\{groups\.find\(\(x\) => x\.group === g\)\?\.steps \?\? \[\]\}/);
    assert.ok(!body.includes("<AddPlanItem"), "no Add CTA on the plan page (PM 2026-12-18)");
    assert.ok(!body.includes("Add another item"), "\"Add another item\" must never be shown");
  });
});

describe("each row is a done / not-done slider with rename, dates and x", () => {
  test("the slider is a switch that submits the opposite status", () => {
    const body = stripComments(ROW);
    assert.match(body, /role="switch"/);
    assert.match(body, /aria-checked=\{isDone\}/);
    /* 2026-12-27: the action is ASYNC now - it still applies the change
       optimistically and still posts inside startTransition, but it also
       tells PlanHeader what it just did and withdraws that in a finally,
       so the milestone bar moves on the tap instead of waiting for the
       round trip. Asserted as "posted inside the transition" rather than
       as one exact spelling. */
      assert.match(body, /startTransition\(async \(\) => \{\s*\n?\s*try \{ await planStepAction\(fd\); \} finally \{ releaseProgress\(id\); \}/, "the switch posts via the action in a transition (optimistic, PM 2026-12-24)");
    assert.match(body, /name="status" value=\{isDone \? "todo" : "done"\}/);
  });

  test("the row shows added / by / done dates and keeps the x and the rename", () => {
    const body = stripComments(ROW);
    assert.match(body, /Added \{dayMonth\(addedOn\)\}/);
    assert.match(body, /by \{dayMonth\(step\.targetDate\)\}/);
    assert.match(body, /done \{dayMonth\(step\.completedAt\.slice\(0, 10\)\)\}/);
    assert.match(body, /startTransition\(async \(\) => \{\s*\n?\s*try \{ await planDeleteStepAction\(fd\); \} finally \{ releaseProgress\(id\); \}/);
    /* PM 2026-12-26: the title's Enter submits the one save form (name+date). */
    assert.match(body, /id=\{`save-\$\{step\.id\}`\}\s+action=\{planTargetDateAction\}/);
    assert.match(body, /name="title"/);
    assert.match(body, /defaultValue=\{step\.title\}/, "the inline title editor keeps the current name");
    assert.match(body, /Done by \(optional\)/);
  });
});

describe("the store stamps the completion date and honours renames", () => {
  test("sliding to done records completedAt; done is FINAL and cannot be slid back", () => {
    const s = stableStep();
    store.setPlanStep(s.id, "done");
    let row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === s.id);
    assert.equal(row?.status, "done");
    assert.ok(row?.completedAt, "completedAt is stamped when done");
    /* PM 2026-12-16: once done, the step locks - a new item is the way to
       repeat it, and the caller is told so. */
    const back = store.setPlanStep(s.id, "todo");
    assert.match(back.note ?? "", /final/i, "sliding back is refused with the reason");
    row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === s.id);
    assert.equal(row?.status, "done", "the status stays done");
    assert.ok(row?.completedAt, "completedAt is NOT cleared");
    /* a todo row can still be changed freely */
    const s2 = stableStep();
    store.setPlanStep(s2.id, "skipped");
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === s2.id)?.status, "skipped");
  });

  test("renaming changes the title in the view; empty rename is ignored", () => {
    const s = stableStep();
    assert.equal(store.renamePlanStep(s.id, "Dance class - drop-in"), true);
    const row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === s.id);
    assert.equal(row?.title, "Dance class - drop-in");
    assert.equal(store.renamePlanStep(s.id, "   "), false, "blank rename refused");
  });

  test("a rename is only allowed on the person's own steps", () => {
    const mine = stableStep();
    asNewcomer(); // a second user, with their own plan
    assert.equal(store.renamePlanStep(mine.id, "hijacked"), false);
  });

  test("the reports tab's done-count comes from the plan itself and re-renders on change", () => {
    const before = store.planView().progress;
    store.setPlanStep(stableStep().id, "done");
    const after = store.planView().progress;
    assert.equal(after.done, before.done + 1);
    assert.equal(after.total, before.total + 1);
    /* every plan action revalidates /reports so the "x of y done" there is live */
    const planActions = ACTIONS.split(/export async function /).slice(1).filter((b) => /^plan\w+Action/.test(b));
    assert.ok(planActions.length >= 4, "found the plan actions");
    for (const b of planActions) {
      assert.match(b, /revalidatePath\("\/reports"\)/, `action revalidates /reports`);
    }
  });
});

test("the source line no longer says 'Kept by ...' (PM 2026-12-17)", () => {
  const section = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/plan/PlanSection.tsx"), "utf8");
  assert.ok(!/Kept by/.test(section.replace(/\{\/\*[\s\S]*?\*\//g, "")), "Kept by is gone from the source line");
  assert.match(section, /Source: \{i\.source\.name\}, last checked \{i\.source\.lastCheckedAt\}\./);
});

describe("the 'basics are done' card is gone for good", () => {
  test("no allBasicsDone computation, no card, no Build-a-rhythm/Find-company CTAs on the plan screen", () => {
    const PLAN = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/plan/page.tsx"), "utf8");
    const code = PLAN.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/allBasicsDone/.test(code), "the basics-done flag is not even computed");
    assert.ok(!/The basics are done/.test(code), "the card heading is gone from the rendered screen");
    assert.ok(!/Build a rhythm|Find company/.test(code), "its CTAs are gone from the plan screen");
  });
});

describe("PM 2026-12-26: 'by' date keeps its own value across tabs, with the year", () => {
  const ROW = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"), "utf8");
  const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
  const PERSIST = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"), "utf8");
  test("dates on the plan render as Day Month Year (year always shown)", () => {
    assert.ok(ROW.includes('day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata"'));
    assert.ok(!ROW.includes('d.split(",")[0]'), "the year-less split is gone");
  });
  test("the 'by' date is shown even when the step is done", () => {
    assert.ok(ROW.includes("{step.targetDate && <> \u00b7 by {dayMonth(step.targetDate)}</>}"));
    assert.ok(!ROW.includes("step.targetDate && !isDone"), "no !isDone guard hides the by date");
  });
  test("completed_at is persisted and hydrated (done date survives a cold lambda)", () => {
    assert.ok(SCHEMA.includes("plan_steps add column if not exists completed_at timestamptz"));
    assert.ok(PERSIST.includes("completed_at: s.completedAt ?? null,"));
    assert.ok(PERSIST.includes("completedAt: r.completed_at == null ? null : String(r.completed_at),"));
  });
});

describe("PM 2026-12-26: a to-do that is not done is always editable (name AND date)", () => {
  const ROW = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanStepRow.tsx"), "utf8");
  test("the title input submits the card's save form, so Enter saves name and date together", () => {
    assert.ok(ROW.includes('form={`save-${step.id}`}'), "title input points at the save form");
    assert.ok(ROW.includes('id={`save-${step.id}`}'), "the date form carries that id");
    assert.ok(ROW.includes("action={planTargetDateAction}"), "the save form posts name+date");
    assert.ok(!ROW.includes("rename-${step.id}"), "the rename-only form is gone");
  });
  test("editing is gated on NOT done only - open todos always render both editors", () => {
    assert.ok(ROW.includes("{open && !isDone ? ("), "title editor renders when open and not done");
    assert.ok(/\{isDone \? \(\s*<span className="muted"[\s\S]*?Done by/.test(ROW), "done shows plain text");
    assert.ok(!/open && isDone/.test(ROW), "no path renders editors for a done step");
  });
});
