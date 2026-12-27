/* PM 2026-12-24: before the home chatbot answers, the model must take THREE
   contexts - (1) the asker's PROFILE (name, likes, dislikes, food, areas,
   profession, summary), (2) the earlier exchanges of the same session,
   (3) the latest credible web results (Brave). Profile must always be
   evaluated first. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src/frontend");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const PROMPT = read("lib/prompts/chatbot-city-answer.v10.md");
const COMPOSE = read("lib/prompts/compose.ts");
const CITY = read("lib/cityAnswer.ts");
const STORE = read("lib/store.ts");
const HOME = read("app/(app)/home/page.tsx");
const REPORTS = read("app/(app)/reports/page.tsx");

describe("chatbot-city-answer.v10 is live and mandates profile-first", () => {
  test("pointer", () => {
    assert.match(COMPOSE, /CHATBOT_ANSWER_PROMPT = "chatbot-city-answer\.v10\.md"/);
  });
  test("instruction 0: read the ASKER PROFILE before answering, never suggest absolute nos", () => {
    assert.ok(CITY.indexOf("ASKER PROFILE (read and weigh this BEFORE answering):") !== -1);
    assert.match(PROMPT, /NEVER suggest or endorse anything on their dislikes\/absolute-nos/);
    assert.match(PROMPT, /three contexts - profile, session history, web results/);
  });
});

describe("the profile context is built and threaded into the model call", () => {
  test("chatbotAsk builds profileCtx from the user + profile and passes it", () => {
    assert.match(STORE, /const profileCtx = \[/);
    assert.match(STORE, /`Name: \$\{me\.displayName\}`/);
    assert.match(STORE, /absolute nos \(NEVER suggest these\)/);
    assert.match(STORE, /answerCityQuestion\(question, cityName, seed\.TODAY\(\), history, profileCtx, \{/);
  });
  test("answerCityQuestion accepts profileCtx and callMistral injects ASKER PROFILE", () => {
    assert.match(CITY, /profileCtx\?: string,/);
    assert.match(CITY, /prefs\?: \{ likes\?: string\[\]; absoluteNos\?: string\[\] \},/);
    assert.ok(CITY.indexOf("ASKER PROFILE (read and weigh this BEFORE answering):") !== -1);
  });
  test("session history is still context #2 and Brave results context #3", () => {
    assert.match(STORE, /const history = s\.messages/);
    assert.match(CITY, /searchForCityQuestion\(question, cityName, prefs\)/);
    assert.match(read("lib/webSearch.ts"), /api\.search\.brave\.com/);
  });
});

describe("copy + reports changes of the same batch", () => {
  test("home empty state says 'in the chatbot'", () => {
    assert.ok(HOME.includes("Ask Ally anything in the chatbot."), "new wording");
    assert.ok(!HOME.includes("in the bar above."), "old wording gone");
  });
  test("Reports keeps the graph card (RhythmCharts) and drops only the week-strip card (RhythmProgress)", () => {
    assert.match(REPORTS, /<RhythmCharts \{\.\.\.rhythmProgress\(\)\} \/>/);
    assert.ok(!/<RhythmProgress/.test(REPORTS.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")), "strip card removed");
  });
});

describe("PM 2026-12-24: helpers see tenure, never 'Day 0' (from the onboarding arrived_on answer)", () => {
  const STORE2 = read("lib/store.ts");
  const HOMEP = read("app/(app)/home/page.tsx");
  test("cityTenureLabel maps each settled-user span", () => {
    assert.match(STORE2, /"Within the last year": "Less than 1 year"/);
    assert.match(STORE2, /"One to three years ago": "1-3 years"/);
    assert.match(STORE2, /"Three to five years ago": "3-5 years"/);
    assert.match(STORE2, /"More than five years ago": "5\+ years"/);
    assert.match(STORE2, /onboardingAnswersOf\(me\.id\)\.arrived_on\?\.value/);
  });
  test("the home header shows '{tenure} in {city}' when a tenure exists, else the day count", () => {
    assert.match(HOMEP, /\{tenure \? `\$\{tenure\} in \$\{cityName\}` : `Day \$\{day\} in \$\{cityName\}`\} · \{areaName\}/);
  });
});

describe("PM 2026-12-24: a bookmarked curation always shows on the bookmark screen", () => {
  const PERSIST = read("lib/persist.ts");
  const STORE3 = read("lib/store.ts");
  const ACT = read("lib/actions.ts");
  const SUP = read("lib/supabase.ts");
  test("sbDeleteStrict throws on failure (like sbSelectStrict/sbUpsertStrict)", () => {
    assert.match(SUP, /export async function sbDeleteStrict[\s\S]*?if \(!res\.ok\) \{[\s\S]*?throw new Error\(/);
  });
  test("the bookmark screen reads saved_picks STRICTLY with retries, falling back to in-memory", () => {
    assert.match(PERSIST, /export async function fetchSavedPicksFromDbStrict/, "strict reader exists");
    assert.match(STORE3, /for \(let attempt = 0; attempt < 4; attempt\+\+\) \{\s*\n\s*try \{\s*\n\s*dbRows = await persist\.fetchSavedPicksFromDbStrict/);
    assert.match(STORE3, /bookmarkRows: saved_picks read failed 4x, using in-memory rows/);
  });
  test("the save/unsave press writes the saved_picks row STRICTLY, awaited, retried", () => {
    assert.match(PERSIST, /export async function persistSavedPickRowStrict/);
    assert.match(PERSIST, /export async function deleteSavedPickRowStrict/);
    assert.match(ACT, /if \(action === "save" \|\| action === "unsave"\) \{[\s\S]*?persistSavedPickRowStrict\((?:store\.currentUser\(\)\.id|me\.id), pickId, at(?:, pk\?\.placeId \?\? null)?(?:, \{\s*\n?\s*distanceM: pk\?\.distanceM \?\? null[^)]*)?\)/);
    assert.match(ACT, /deleteSavedPickRowStrict\((?:store\.currentUser\(\)\.id|me\.id), pickId\)/);
    assert.match(ACT, /for \(let attempt = 0; attempt < 3 && !done; attempt\+\+\)/);
  });
});

describe("PM 2026-12-25: clicking Ask in Find Company never 404s (draft survives cold lambdas)", () => {
  const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
  const PERSIST2 = read("lib/persist.ts");
  const STORE4 = read("lib/store.ts");
  const PAGE = read("app/(app)/chats/new/page.tsx");
  test("chat_drafts table exists in the schema", () => {
    assert.match(SCHEMA, /create table if not exists chat_drafts \(/);
  });
  test("stageChatDraft awaits a retried STRICT chat_drafts write", () => {
    assert.match(STORE4, /await persist\.persistChatDraftStrict\(uid, draft\)/);
    assert.match(STORE4, /for \(let attempt = 0; attempt < 3 && !marked; attempt\+\+\)/);
  });
  test("the agree screen recovers the draft from the DB and never calls notFound() for it", () => {
    assert.match(PAGE, /const draft = await chatDraftFor\(currentUser\(\)\.id, draftId\);/);
    const draftBlock = PAGE.slice(PAGE.indexOf("if (draftId) {"), PAGE.indexOf("if (reqId) {"));
    assert.ok(!/notFound\(\)/.test(draftBlock), "no 404 in the draft branch");
    assert.match(draftBlock, /redirect\(`\/chats\/new\?q=/);
  });
  test("confirmChatDraft also falls back to the persisted draft and deletes the row when consumed", () => {
    assert.match(STORE4, /fetchChatDraftsForUserStrict\(uid\)/);
    assert.match(STORE4, /deleteChatDraftStrict\(uid, draft\.id\)/);
  });
});
