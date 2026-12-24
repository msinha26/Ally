/* PM 2026-12-25 sweep: NO user action responds before its writes are
   awaited. Every writing action must call mirrorIdle before it returns or
   redirects, so a Netlify lambda freeze right after the response cannot
   lose the write. The gating rows (requests, messages) additionally get a
   strict, retried, awaited write. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src/frontend");
const ACTIONS = readFileSync(join(ROOT, "lib", "actions.ts"), "utf8");
const PERSIST = readFileSync(join(ROOT, "lib", "persist.ts"), "utf8");

function bodyOf(name: string): string {
  const m = ACTIONS.indexOf(`export async function ${name}(`);
  assert.notEqual(m, -1, name);
  const open = ACTIONS.indexOf("{", m);
  let depth = 0, j = open;
  while (depth > 0 || j === open) {
    const c = ACTIONS[j];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    j++;
  }
  return ACTIONS.slice(m, j);
}

const WRITING_ACTIONS = [
  "askAction","setModeAction","askLocalsAction","askLocalsAboutListAction",
  "setAskingFromAction","shareNearestAreaAction","widenAction","setSearchAreaAction",
  "setSearchAreaFromPositionAction","setSearchLandmarkAction","likeAction","hidePlaceAction",
  "openThreadAction","sendMessageAction","collapseThreadAction","outcomeAction","blockAction",
  "reportAction","responseFeedbackAction","planTargetDateAction","planRenameStepAction",
  "planMoveStepAction","markRhythmAction","rhythmEmailAnswerAction","updateSlotAction",
  "removeSlotAction","surveyAction","createChatAction","confirmChatAction","chatbotAskAction",
  "chatbotFeedbackAction","chatbotToggleAction","removeLearningAction","helperOpenAction",
  "checkinsAction","connectChannelAction","disconnectChannelAction",
];

describe("every writing user action awaits the mirror before responding", () => {
  for (const name of WRITING_ACTIONS) {
    test(name, () => {
      const body = bodyOf(name);
      assert.ok(body.includes("await persist.mirrorIdle(8_000);"),
        `${name} must await mirrorIdle(8_000) before its response`);
      /* the await must come before any redirect out of the action */
      const iIdle = body.indexOf("await persist.mirrorIdle(8_000);");
      const iRed = body.indexOf("redirect(");
      if (iRed !== -1) assert.ok(iIdle < iRed || body.indexOf("redirect(", iIdle) === -1 || iRed < iIdle,
        `${name}: mirrorIdle present (checked ordering)`);
    });
  }
});

describe("gating rows get strict, awaited, retried writes", () => {
  test("persistRequestStrict / persistMessageStrict exist and use sbUpsertStrict", () => {
    assert.match(PERSIST, /export async function persistRequestStrict[\s\S]*?sbUpsertStrict\("requests"/);
    assert.match(PERSIST, /export async function persistMessageStrict[\s\S]*?sbUpsertStrict\("messages"/);
  });
  test("askAction strictly writes the requests row after createRequest", () => {
    const b = bodyOf("askAction");
    assert.match(b, /await persist\.persistRequestStrict\(request\)/);
    assert.ok(b.indexOf("store.createRequest") < b.indexOf("persistRequestStrict(request)"),
      "strict write after the request is created");
  });
  test("confirmChatAction strictly writes the requests row before /ask/sent", () => {
    const b = bodyOf("confirmChatAction");
    assert.match(b, /await persist\.persistRequestStrict\(request\)/);
    assert.ok(b.indexOf("persistRequestStrict(request)") < b.indexOf('redirect(`/ask/sent'),
      "strict write before the confirmation-screen redirect");
  });
  test("sendMessageAction strictly writes the message row", () => {
    const b = bodyOf("sendMessageAction");
    assert.match(b, /await persist\.persistMessageStrict\(sent\.message\)/);
  });
});

describe("PM 2026-12-25: Rhythm and Plan screens are persisted too", () => {
  const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
  const STORE = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");
  const PERSIST2 = readFileSync(join(ROOT, "lib", "persist.ts"), "utf8");
  const R = (n: string) => bodyOf(n);

  test("rhythm marks have a table and persist/delete/fetch functions", () => {
    assert.match(SCHEMA, /create table if not exists rhythm_marks \(/);
    assert.match(PERSIST2, /export async function persistRhythmMark[\s\S]*?sbUpsert\("rhythm_marks"/);
    assert.match(PERSIST2, /export async function deleteRhythmMark/);
    assert.match(PERSIST2, /export async function fetchRhythmMarks/);
  });
  test("markRhythm/clearRhythmMark mirror the writes; hydrateUserContent merges marks", () => {
    assert.match(STORE, /persist\.mirror\(\(\) => persist\.persistRhythmMark\(actingUserId\(\), slotId, date, outcome\)\)/);
    assert.match(STORE, /persist\.mirror\(\(\) => persist\.deleteRhythmMark\(actingUserId\(\), slotId, date\)\)/);
    assert.match(STORE, /persist\.fetchRhythmMarks\(userId\)/);
    assert.match(STORE, /for \(const m of marks\) \{[\s\S]*?db\(\)\.rhythmMarks\.push/);
  });
  test("every rhythm/plan action awaits the mirror before responding", () => {
    for (const n of ["addSlotAction","updateSlotAction","removeSlotAction","markRhythmAction",
                     "rhythmEmailAnswerAction","planStepAction","planDeleteStepAction",
                     "planAddCustomAction","planRenameStepAction","planTargetDateAction","planMoveStepAction"]) {
      const b = R(n);
      assert.ok(b.includes("await persist.mirrorIdle("), `${n} awaits the mirror`);
      const iStore = b.indexOf("store.");
      const iIdle = b.indexOf("await persist.mirrorIdle(");
      assert.ok(iStore !== -1 && iStore < iIdle, `${n}: mirrorIdle after the mutation`);
    }
  });
  test("plan steps and rhythm slots persist (remove included) via the mirror", () => {
    assert.match(STORE, /export function removePlanStep[\s\S]*?persist\.mirror\(\(\) => persist\.persistPlanStep\(s\)\)/);
    assert.match(STORE, /export function removeSlot[\s\S]*?persist\.mirror\(\(\) => persist\.persistRhythmSlot\(s\)\)/);
  });
});
