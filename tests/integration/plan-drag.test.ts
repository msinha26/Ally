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
const HEADER = readFileSync(join(PLAN_DIR, "PlanHeader.tsx"), "utf8");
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
    /* PM 2026-12-24: the "Nothing here yet" sentence is removed - an empty
       section shows only its heading and ADD button. Comments are stripped
       before the absence check. */
    const sectionNoComments = SECTION.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
    assert.doesNotMatch(sectionNoComments, /Nothing here yet/,
      "an empty section no longer shows the helper sentence");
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
    assert.match(block!, /store\.movePlanStepToGroup\(stepId, group, beforeStepId\)/);
    assert.match(block!, /revalidatePath\("\/plan"\)/);
  });
});

describe("drag up/down within the same section (PM 2026-12-16)", () => {
  test("dropping onto a row lands the item just above it", () => {
    const a = store.addCustomPlanStep("First item", null)!;
    const b = store.addCustomPlanStep("Second item", null)!;
    const c = store.addCustomPlanStep("Third item", null)!;
    /* all in leisure, positions 1,2,3 (seeded steps sit elsewhere) */
    assert.equal(store.movePlanStepToGroup(c.id, "leisure", a.id), true, "move c above a");
    const order = store.planView().groups.find((g) => g.group === "leisure")!.steps
      .filter((s) => [a.id, b.id, c.id].includes(s.id)).map((s) => s.id);
    assert.deepEqual(order, [c.id, a.id, b.id], "c is now first in the section");
  });

  test("dropping onto a row in ANOTHER section moves and positions there", () => {
    const a = store.addCustomPlanStep("Alpha", null)!;
    const seeded = store.planView().groups.flatMap((g) => g.steps)[0];
    assert.ok(seeded, "a seeded step exists");
    const targetGroup = store.planView().groups.find((g) => g.steps.some((s) => s.id === seeded.id))!.group;
    assert.equal(store.movePlanStepToGroup(a.id, targetGroup, seeded.id), true);
    const row = rowOf(a.id)!;
    assert.equal(row.group, targetGroup, "moved into the target section");
    const ids = store.planView().groups.find((g) => g.group === targetGroup)!.steps.map((s) => s.id);
    assert.equal(ids[0], a.id, "landed above the row it was dropped on");
  });

  test("dropping onto itself or an unknown row is refused", () => {
    const a = store.addCustomPlanStep("Solo", null)!;
    assert.equal(store.movePlanStepToGroup(a.id, "leisure", a.id), false);
    assert.equal(store.movePlanStepToGroup(a.id, "leisure", "ps-nope"), false);
  });

  test("the row is a drop target carrying beforeStepId; the toggle is on the right with the status below it", () => {
    assert.match(ROW, /fd\.set\("beforeStepId", step\.id\)/);
    assert.match(ROW, /onDrop=\{dropOnRow\}/);
    /* the switch column comes AFTER the title button and BEFORE the x */
    const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const titleAt = body.indexOf("setOpen((v) => !v)");
    const switchAt = body.indexOf('role="switch"');
    const xAt = body.indexOf("planDeleteStepAction", switchAt);
    assert.ok(titleAt >= 0 && switchAt > titleAt && xAt > switchAt,
      "order in the row: title, then the toggle at the right, then the x");
    assert.match(body, /\{STATUS_TEXT\[step\.status\]\}/, "the status text sits below the toggle");
  });

  test("the 'moved up because you found a place' message is gone", () => {
    const storeSrc = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.ok(!storeSrc.replace(/\/\*[\s\S]*?\*\//g, "").includes("Moved up because you found a place"));
    assert.ok(!ROW.includes("reorderNote &&"), "the row no longer renders a reorder note");
  });
});

test("the toggle's message says done cannot be reset to undone (PM 2026-12-17)", () => {
  assert.match(ROW, /Slide to mark done\. Once done, it can't be reset to undone/,
    "the tooltip keeps the message");
  assert.ok(!/To repeat it, add a new item below/.test(ROW),
    "the 'done is final' sentence is removed from the row itself");
});

test("the task name is edited inline in the row - cursor at the end, Enter saves, no separate rename box (PM 2026-12-17)", () => {
  const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  /* PM 2026-12-26: the inline input submits the card's one save form, so
     Enter saves name AND date together. */
  assert.match(body, /\{open && !isDone \? \([\s\S]*?<input\s*form=\{`save-\$\{step\.id\}`\}/,
    "the title becomes an input when the row is open and NOT done");
  assert.match(body, /ref=\{\(el\) => \{[\s\S]*?el\.focus\(\);[\s\S]*?el\.setSelectionRange\(el\.value\.length, el\.value\.length\);/,
    "focus + cursor AFTER the last character set in the ref callback");
  assert.ok(!/autoFocus/.test(body), "autoFocus alone left the cursor at the start");
  assert.match(body, /if \(e\.key === "Enter"\)[\s\S]*?requestSubmit\(\)/, "Enter saves");
  assert.match(body, /<form\s+id=\{`save-\$\{step\.id\}`\}\s+action=\{planTargetDateAction\}/, "the one save form carries name+date");
  assert.ok(!/Rename this item/.test(body), "the separate rename textbox is gone");
  assert.match(body, /<span aria-hidden="true" style=\{\{ color: "var\(--ink-muted\)", fontSize: 14 \}}>→<\/span>/,
    "the open title input leads with the reference card's arrow glyph");
});

test("the to-do action panel has a single CTA - Save (PM 2026-12-17)", () => {
  const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const submitButtons = body.match(/type="submit"/g) ?? [];
  /* one submit in the done-toggle form, one in the delete form, one Save in
     the panel - and no Set/Change button any more */
  assert.ok(!/\{step\.targetDate \? "Change" : "Set"\}/.test(body), "no Set/Change CTA");
  assert.equal((body.match(/>\s*Save\s*</g) ?? []).length, 1, "exactly one Save CTA in the panel");
});

describe("an ADD button after the last item of every category (PM 2026-12-17)", () => {
  const SECTION = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/plan/PlanSection.tsx"), "utf8");

  test("each section renders + ADD posting title and its own group", () => {
    assert.match(SECTION, /<input type="hidden" name="group" value=\{group\} \/>/);
    assert.match(SECTION, /startTransition\(\(\) => planAddCustomAction\(fd\)\)/, "ADD posts via the action in a transition, after an optimistic row (PM 2026-12-24)");
    /* ADD resets the All / To do / Done filter to All on submit, so a fresh
       to-do is never hidden under the Done filter (PM 2026-12-22). */
    assert.match(SECTION, /onSubmit=\{\(\) => \{/);
    assert.match(SECTION, /setAttribute\("data-filter", "all"\)/);
    assert.match(SECTION, /CustomEvent\("ally:plan-filter", \{ detail: "all" \}\)/);
    /* The "+" is its own aria-hidden span since 2026-12-21, so the
       label reads "ADD" to a screen reader and "+ ADD" on screen. */
    assert.match(SECTION, /<span aria-hidden="true">\+<\/span> ADD/);
    assert.match(SECTION, /aria-label=\{`Add a task to \$\{label\}`\}/);
  });

  test("EXCEPT \"Getting around\" (PM 2026-12-21)", () => {
    /* "There must be no ADD after 'Getting around' section in Plan
       screen." That section carries Ally's own fetched city content -
       something to read, with a source and a last-checked date - not a
       list of your own tasks. */
    assert.match(SECTION, /\{group !== "transport" && \(/,
      "the add form is gated on the group");
    const gate = SECTION.indexOf('{group !== "transport" && (');
    assert.ok(gate > -1 && gate < SECTION.indexOf("</span> ADD"),
      "the gate must wrap the button, not sit after it");
  });

  test("and 'Getting around' is the transport group, so the gate hits it", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/plan/page.tsx"), "utf8");
    assert.match(PAGE, /transport: "Getting around",/);
  });

  test("the store lands a group-passed add at the end of THAT section", () => {
    const a = store.addCustomPlanStep("In home section", null, "home")!;
    const b = store.addCustomPlanStep("Another home one", null, "home")!;
    const home = store.planView().groups.find((g) => g.group === "home")!.steps.map((s) => s.id);
    assert.ok(home.indexOf(b.id) > home.indexOf(a.id), "appended after the previous add in the same section");
    assert.equal(home[home.length - 1], b.id, "new task is the last item of its category");
    const c = store.addCustomPlanStep("Leisure one", null, "leisure")!;
    assert.ok(store.planView().groups.find((g) => g.group === "leisure")!.steps.some((s) => s.id === c.id));
    /* an unknown group is refused politely (falls back to leisure default) */
    const d = store.addCustomPlanStep("Nope", null, "not-a-group")!;
    assert.ok(store.planView().groups.find((g) => g.group === "leisure")!.steps.some((s) => s.id === d.id));
    assert.ok(a && b && c);
  });
});

test("the 'Being company for' row is one left-aligned row: checkbox, label, then the who-dropdown - no floating label (PM 2026-12-18)", () => {
  const c = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/me/Controls.tsx"), "utf8");
  const body = c.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const row = body.slice(body.indexOf('name="company"'), body.indexOf("</select>"));
  assert.ok(!/justifyContent: "space-between"/.test(row), "no space-between - the label no longer floats at the far right");
  const cbAt = row.indexOf('name="company"');
  /* PM 2026-12-21: the settings screen moved to the .st- scope, so the
     label carries .st-check-label. The ORDER being pinned - checkbox,
     label, then the dropdown, with no space-between - is unchanged. */
  const labelAt = row.indexOf('<span className="st-check-label">Being company for</span>');
  const selAt = row.indexOf('name="companyFor"');
  assert.ok(cbAt >= 0 && labelAt > cbAt && selAt > labelAt, "checkbox, label, dropdown in reading order");
});

test("the open edit input carries the dark focus border of the reference card; a DONE step's title and date are not editable (PM 2026-12-17)", () => {
  const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(body, /borderRadius: 12, border: "1px solid var\(--ink\)"/, "the open title input: dark border, 12px radius, white fill - the reference card's focused field");
  assert.match(body, /\{open && !isDone \? \([\s\S]*?<input/, "the title input only renders when the step is NOT done");
  assert.match(body, /\{isDone \? \(\s*<span className="muted"[\s\S]*?Done by/, "a done step shows the date as plain text, no form");
  const doneBranch = body.slice(body.indexOf("{isDone ? ("), body.indexOf(") : (", body.indexOf("{isDone ? (")));
  assert.ok(!doneBranch.includes("<form"), "no date form in the done branch");
});

test("the milestone bar is ONE line with ONE segment per category, clickable to that section (PM 2026-12-23)", () => {
  const body = HEADER.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/SEGMENTS|repeat\(5, 1fr\)/.test(body), "no fixed multi-segment bar");
  /* shownCats = the server cats plus whatever a row has done optimistically. */
  assert.match(body, /shownCats\.map\(\(c\) => \(/, "one segment per category");
  assert.match(body, /onClick=\{\(\) => goTo\(c\.group\)\}/, "clicking a segment navigates to its section");
  assert.match(body, /scrollIntoView/, "navigation scrolls to the category section");
  /* 2026-12-27: the same arithmetic, moved into ./progress.ts so it can be
     tested on its own rather than only grepped for here - a segment that
     fills wrongly is something a person SEES, and "0 of 0" must read as
     empty, not full. See tests/unit/plan-milestone-bar.test.ts. */
  assert.match(body, /width: segmentWidth\(c\)/, "a segment fills by its category's progress");
  const prog = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "progress.ts"), "utf8");
  assert.match(prog, /cat\.total > 0 \? `\$\{Math\.round\(\(cat\.done \/ cat\.total\) \* 100\)\}%` : "0%"/,
    "and that is still proportional fill, not a rounded lie");
  const css = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "globals.css"), "utf8");
  assert.match(css, /\.pl-bar \{[^}]*display: flex[^}]*\}/, "one flexible line, never wrapping into several");
  assert.ok(!/grid-template-columns: repeat\(5/.test(css), "the fixed 5-column grid is gone");
  const sec = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanSection.tsx"), "utf8");
  assert.match(sec, /id=\{`pl-sec-\$\{group\}`\}/, "each section has a navigation anchor");
});

test("the cursor is ALWAYS after the last character when the editor opens (PM 2026-12-17)", () => {
  const body = ROW.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(body, /const caretAtEnd = useRef\(true\);/);
  assert.match(body, /requestAnimationFrame\(toEnd\)/, "caret re-set after the next paint, some browsers reset it after the ref callback");
  assert.match(body, /onFocus=\{\(e\) => \{[\s\S]*?if \(caretAtEnd\.current\)[\s\S]*?el\.setSelectionRange\(el\.value\.length, el\.value\.length\);/,
    "a focus arriving while the editor just opened still lands at the end");
  assert.match(body, /onKeyDown=\{\(e\) => \{[\s\S]*?caretAtEnd\.current = false;/, "the first keystroke hands the caret to the person");
  /* PM 2026-12-22: a SPACEBAR in the task name must not collapse the card.
     The toggle is a DIV[role=button], not a <button> - a real button
     natively clicks on space - and the input stops keydown/keyup. */
  assert.match(body, /<div\s+role="button"\s+tabIndex=\{0\}/, "the row toggle is a div, so no native space-click");
  assert.match(body, /if \(e\.target !== e\.currentTarget\) return;/,
    "keys from the nested title input never toggle the card");
  assert.match(body, /onKeyDown=\{\(e\) => \{\s*e\.stopPropagation\(\);\s*caretAtEnd\.current = false;/,
    "keydown is stopped at the input");
  assert.match(body, /onKeyUp=\{\(e\) => \{ e\.stopPropagation\(\); \}\}/,
    "keyup is stopped too");
  assert.match(body, /caretAtEnd\.current = true;\s*setOpen\(\(v\) => !v\)/, "reopening the row re-arms the end caret");
});
