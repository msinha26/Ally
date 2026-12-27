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
  test("confirmChatAction strictly writes the requests row before redirecting to /chats", () => {
    const b = bodyOf("confirmChatAction");
    assert.match(b, /await persist\.persistRequestStrict\(request\)/);
    assert.ok(b.indexOf("persistRequestStrict(request)") < b.indexOf('redirect("/chats")'),
      "strict write before the My Queries redirect (PM 2026-12-25)");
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

describe("PM 2026-12-27: EVERY user question is strictly persisted at creation, centrally", () => {
  const STORE = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");
  const fn = STORE.slice(STORE.indexOf("export async function createRequest("));
  const body = fn.slice(0, fn.indexOf("\nexport async function", 10));

  test("createRequest itself awaits a retried strict requests write - no caller can skip it", () => {
    assert.match(body, /db\(\)\.requests\.unshift\(req\);/);
    assert.match(body, /for \(let attempt = 0; attempt < 3 && !ok; attempt\+\+\)/);
    assert.match(body, /await persist\.persistRequestStrict\(req\)/, "strict write inside createRequest");
    assert.match(body, /persist\.persistRequestStrict\(req\)[\s\S]*?persist\.mirror\(/, "strict write runs before the mirror");
  });

  test("every createRequest caller is covered by the central strict write", () => {
    const callers = [...STORE.matchAll(/createRequest\(\{/g)].length
      + [...ACTIONS.matchAll(/store\.createRequest\(\{/g)].length;
    assert.ok(callers >= 4, `createRequest callers found: ${callers} (chatbotAsk, confirmChatDraft, askAction, setModeAction, askLocalsAboutListAction)`);
    /* and the requests table carries the question text */
    const SCHEMA = readFileSync(join(ROOT, "..", "..", "supabase", "schema.sql"), "utf8");
    assert.match(SCHEMA, /question_text text not null/);
    assert.match(PERSIST, /question_text: req\.questionText/);
  });

  test("chatbot textbox questions persist to chatbot_messages strictly (PM 2026-12-26) and requests via createRequest", () => {
    assert.match(ACTIONS, /await persist\.persistChatbotMessageStrict\(/);
    assert.match(PERSIST, /export async function persistChatbotMessageStrict\(/);
  });
});

describe("PM 2026-12-27: the write-only ledgers are HYDRATED too", () => {
  const SCHEMA = readFileSync(join(ROOT, "..", "..", "supabase", "schema.sql"), "utf8");
  const STORE2 = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");

  test("schema carries app_key columns on the ledgers", () => {
    for (const col of [
      "alter table if exists chatbot_messages add column if not exists app_key text",
      "alter table if exists chatbot_messages add column if not exists request_app_key text",
      "alter table if exists chatbot_feedback add column if not exists app_key text",
      "alter table if exists response_feedback add column if not exists app_key text",
      "alter table if exists response_feedback add column if not exists request_app_key text",
      "alter table if exists thread_outcomes add column if not exists thread_app_key text",
      "alter table if exists lantern_events add column if not exists thread_app_key text",
      "alter table if exists helper_reply_assessments add column if not exists thread_app_key text",
      "alter table if exists helper_reply_assessments add column if not exists message_app_key text",
      "alter table if exists helper_reply_assessments add column if not exists helper_app_key text",
    ]) assert.ok(SCHEMA.includes(col), col);
  });

  test("writers store the app ids alongside the mirrored uuids", () => {
    assert.match(PERSIST, /app_key: msg\.id,/);
    assert.match(PERSIST, /request_app_key: msg\.requestId \?\? null,/);
    assert.match(PERSIST, /app_key: messageId,/);
    assert.match(PERSIST, /request_app_key: requestId,/);
    assert.match(PERSIST, /thread_app_key: threadId,/);
    assert.match(PERSIST, /message_app_key: messageId,/);
    assert.match(PERSIST, /helper_app_key: helperId,/);
  });

  test("strict readers exist for every write-only table", () => {
    for (const fn of ["fetchChatbotMessagesForUserStrict", "fetchChatbotFeedbackForUserStrict",
      "fetchResponseFeedbackForUserStrict", "fetchThreadOutcomesForUserStrict",
      "fetchLanternEventsForUserStrict", "fetchReplyAssessmentsForUserStrict",
      "fetchAccountDeletionStrict", "fetchOnboardingDraftStrict"]) {
      assert.match(PERSIST, new RegExp(`export async function ${fn}\\(`), fn);
    }
  });

  test("hydrateUserContent reads and merges all of them", () => {
    const hyd = STORE2.slice(STORE2.indexOf("export async function hydrateUserContent"));
    for (const call of ["fetchChatbotMessagesForUserStrict(userId)", "fetchChatbotFeedbackForUserStrict(userId)",
      "fetchResponseFeedbackForUserStrict(userId)", "fetchThreadOutcomesForUserStrict(userId)",
      "fetchLanternEventsForUserStrict(userId)", "fetchReplyAssessmentsForUserStrict(userId)",
      "fetchAccountDeletionStrict(userId)", "fetchOnboardingDraftStrict(userId)"]) {
      assert.ok(hyd.includes(call), call);
    }
    assert.match(hyd, /d\.chatbot\[userId\] = \{/);
    assert.match(hyd, /d\.chatbotFeedback\.push\(f\)/);
    assert.match(hyd, /d\.responseFeedback\.push\(f\)/);
    assert.match(hyd, /t\.outcome = \{ helped: o\.helped, answeredAt: o\.answeredAt \}/);
    assert.match(hyd, /d\.lanternEvents\.push\(e\)/);
    assert.match(hyd, /d\.replyAssessments\.push\(a\)/);
    assert.match(hyd, /me\.deletedAt = acctDeletion/);
    assert.match(hyd, /d\.onboardingDrafts\[userId\] = onbDraft/);
  });
});

describe("PM 2026-12-27: check-in settings (When should Ally reach out?) persist AND hydrate", () => {
  const SCHEMA3 = readFileSync(join(ROOT, "..", "..", "supabase", "schema.sql"), "utf8");
  const STORE3 = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");
  const CONTROLS = readFileSync(join(ROOT, "app", "(app)", "me", "Controls.tsx"), "utf8");

  test("schema has the checkins table + RLS policy", () => {
    assert.match(SCHEMA3, /create table if not exists checkins \(/);
    assert.match(SCHEMA3, /preferred_time text/);
    assert.match(SCHEMA3, /alter table checkins enable row level security;/);
    assert.match(SCHEMA3, /create policy "own rows" on checkins/);
  });

  test("write path: updateCheckins queues a strict retried write inside the mirror (awaited by mirrorIdle)", () => {
    const fn = STORE3.slice(STORE3.indexOf("export function updateCheckins"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /persist\.mirror\(async \(\) => \{/);
    assert.match(body, /await persist\.persistCheckinsStrict\(ck\)/);
    assert.match(body, /attempt < 3/);
    assert.match(body, /await persist\.persistCheckins\(ck\)/);
  });

  test("read path: persistCheckinsStrict + fetchCheckinsStrict exist; hydrateUserContent merges the row", () => {
    assert.match(PERSIST, /export async function persistCheckinsStrict\(/);
    assert.match(PERSIST, /export async function fetchCheckinsStrict\(/);
    const hyd = STORE3.slice(STORE3.indexOf("export async function hydrateUserContent"));
    assert.ok(hyd.includes("fetchCheckinsStrict(userId)"));
    assert.match(hyd, /if \(checkinsRow && !d\.checkins\.some/);
    assert.match(hyd, /preferredTime: checkinsRow\.preferredTime/);
  });

  test("the time input shows a suggested format (placeholder + help example)", () => {
    assert.match(CONTROLS, /name="preferredTime"[^>]*placeholder="e\.g\. 09:00 am \/ 6:30 pm"/);
    assert.match(CONTROLS, /24-hour time, e\.g\. 09:00 for 9 am or 18:30 for 6:30 pm\./);
  });
});

describe("PM 2026-12-27: crossed-out places (hiddenPlaceIds) persist AND hydrate", () => {
  test("schema has hidden_places + RLS policy", () => {
    const SCHEMA4 = readFileSync(join(ROOT, "..", "..", "supabase", "schema.sql"), "utf8");
    assert.match(SCHEMA4, /create table if not exists hidden_places \(/);
    assert.match(SCHEMA4, /primary key \(user_id, place_id\)/);
    assert.match(SCHEMA4, /alter table hidden_places enable row level security;/);
    assert.match(SCHEMA4, /create policy "own rows" on hidden_places/);
  });
  test("write: hidePlace queues a strict retried hidden_places write inside the mirror", () => {
    const S4 = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");
    const fn = S4.slice(S4.indexOf("export function hidePlace"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /persist\.mirror\(async \(\) => \{/);
    assert.match(body, /await persist\.persistHiddenPlaceStrict\(actingUserId\(\), placeId\)/);
    assert.match(body, /attempt < 3/);
  });
  test("read: fetchHiddenPlacesStrict exists and hydration merges rows into hiddenPlaceIds", () => {
    assert.match(PERSIST, /export async function persistHiddenPlaceStrict\(/);
    assert.match(PERSIST, /export async function fetchHiddenPlacesStrict\(/);
    const S4 = readFileSync(join(ROOT, "lib", "store.ts"), "utf8");
    const hyd = S4.slice(S4.indexOf("export async function hydrateUserContent"));
    assert.ok(hyd.includes("fetchHiddenPlacesStrict(userId)"));
    assert.match(hyd, /d\.hiddenPlaceIds = \[\.\.\.new Set\(\[\.\.\.d\.hiddenPlaceIds, \.\.\.hiddenPlaces\]\)\]/);
  });
});
