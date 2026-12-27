/* PM 2026-12-25: chosen housing areas and the home curation vanished after
   a tab switch onto a COLD lambda, even though onboarding_answers rows were
   written at confirm. Root cause: hydrateUserContent never read the answers
   back, so db().onboardingAnswers was empty and the area pins unset.
   Pinned: the strict read exists, hydration merges it per-account, and the
   home/anchor area pins are re-derived from the hydrated answers.
   Run: node --test tests/unit/onboarding-answers-hydration.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const PERSIST = read("src/frontend/lib/persist.ts");
const STORE = read("src/frontend/lib/store.ts");
const SESSION = read("src/frontend/lib/session.ts");

describe("fetchOnboardingAnswersStrict (persist.ts)", () => {
  test("exists and reads onboarding_answers strictly, keyed by the mirrored uuid", () => {
    assert.match(PERSIST, /export async function fetchOnboardingAnswersStrict\(/);
    const fn = PERSIST.slice(PERSIST.indexOf("export async function fetchOnboardingAnswersStrict"));
    assert.match(fn, /sbSelectStrict\(\s*"onboarding_answers"/);
    assert.match(fn, /select=question_key,value_text,modality/);
    assert.match(fn, /user_id=eq\.\$\{encodeURIComponent\(mirrorUuid\(userId\)\)\}/);
  });
  test("maps rows to { value, skipped, modality }", () => {
    const fn = PERSIST.slice(PERSIST.indexOf("export async function fetchOnboardingAnswersStrict"));
    assert.match(fn, /value,\s*skipped:/);
    assert.match(fn, /modality: r\.modality === "spoken" \? "spoken" : "typed"/);
  });
});

describe("hydrateUserContent merges the answers and re-derives the area pins", () => {
  const hyd = STORE.slice(STORE.indexOf("export async function hydrateUserContent"));
  test("fetches the answers (strict, retried) inside hydration", () => {
    assert.match(hyd, /persist\.fetchOnboardingAnswersStrict\(userId\)/);
    assert.match(hyd, /attempt < 3/);
  });
  test("merges into db().onboardingAnswers[userId], in-process rows win", () => {
    assert.match(hyd, /d\.onboardingAnswers\[userId\] \?\?= \{\}/);
    assert.match(hyd, /if \(!myAnswers\[k\]\) myAnswers\[k\] = v;/);
  });
  test("re-derives homeAreaId from the hydrated home_area answer", () => {
    assert.match(hyd, /if \(!me2\.homeAreaId\)/);
    assert.match(hyd, /myAnswers\.home_area\?\.value/);
    assert.match(hyd, /me2\.homeAreaId = area\.id; me2\.homeAreaName = area\.name;/);
  });
  test("re-derives anchorAreaId from the hydrated anchor_address answer", () => {
    assert.match(hyd, /if \(!me2\.anchorAreaId\)/);
    assert.match(hyd, /myAnswers\.anchor_address\?\.value/);
    assert.match(hyd, /me2\.anchorAreaId = area\.id; me2\.anchorAreaName = area\.name;/);
  });
  test("restores hasPlace on the profile from the has_place answer", () => {
    assert.match(hyd, /myAnswers\.has_place\?\.value/);
    assert.match(hyd, /p2\.hasPlace = \/\^yes\/i\.test\(hasPlaceAns\)/);
  });
});

describe("the gate still hydrates on every protected request", () => {
  test("requireUser calls hydrateUserContent before setActingUser", () => {
    const gate = SESSION.slice(SESSION.indexOf("await store.hydrateUserContent"));
    assert.ok(
      gate.indexOf("await store.hydrateUserContent(account.userId);")
        < gate.indexOf("store.setActingUser(account.userId);", 10),
    );
  });
});

describe("PM 2026-12-25: Settings 'How others see you' is prepopulated on a cold lambda", () => {
  const PERSIST2 = read("src/frontend/lib/persist.ts");
  const STORE2 = read("src/frontend/lib/store.ts");
  test("fetchPublicSummaryStrict exists and reads profile_public_summaries strictly", () => {
    assert.match(PERSIST2, /export async function fetchPublicSummaryStrict\(/);
    const fn = PERSIST2.slice(PERSIST2.indexOf("export async function fetchPublicSummaryStrict"));
    assert.match(fn, /sbSelectStrict\(\s*"profile_public_summaries"/);
    assert.match(fn, /select=summary,visible,agreed_at/);
  });
  test("hydrateUserContent reads it strictly with retries (not the swallowing fetch)", () => {
    const hyd = STORE2.slice(STORE2.indexOf("export async function hydrateUserContent"));
    assert.match(hyd, /persist\.fetchPublicSummaryStrict\(userId\)/);
    assert.ok(!/persist\.fetchPublicSummary\(userId\)/.test(hyd), "swallowing read no longer used in hydration");
  });
  test("the hydrated row lands on me.publicSummary for the Settings screen", () => {
    const hyd = STORE2.slice(STORE2.indexOf("export async function hydrateUserContent"));
    assert.match(hyd, /me\.publicSummary\.summary = publicSummary\.summary/);
  });
  test("the write side persists the approved summary at confirm", () => {
    const STORE3 = STORE2;
    assert.match(STORE3, /persistPublicSummary\(/);
  });
});

describe("PM 2026-12-26: the approved public summary is persisted at 'Looks right'", () => {
  test("applyOnboardingAnswers queues persistPublicSummary, guarded so earlier failures cannot skip it", () => {
    const STORE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    const block = STORE.slice(STORE.indexOf("persist.mirror(async () => {\n    /* Each write is guarded"));
    assert.match(block, /persistOnboardingAnswers failed[\s\S]*?persistPublicSummary\(p\.userId/);
    assert.match(block, /if \(currentUser\(\)\.publicSummary\.summary\) \{/);
  });
  test("the complete route writes profile_public_summaries strictly and awaited", () => {
    const ROUTE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "onboarding", "complete", "route.ts"), "utf8");
    assert.match(ROUTE, /persistPublicSummary\(currentUser\(\)\.id, summaryPublicNow, currentUser\(\)\.publicSummary\.visible\)/);
    assert.match(ROUTE, /public summary strict write failed 3x/);
  });
});

describe("PM 2026-12-26: 'How others see you' falls back to the approved AI draft", () => {
  test("hydration reads the latest ai_draft from profile_history when profile_public_summaries is empty", () => {
    const STORE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    assert.match(STORE, /persist\.fetchLatestProfileDraft\(userId\)/);
    assert.match(STORE, /else \{[\s\S]*?me\.publicSummary\.summary = draftPublic;/);
    assert.match(STORE, /if \(me && draftPublic && !me\.publicSummary\.summary\)/);
  });
});

describe("PM 2026-12-26: learnings persist and hydrate", () => {
  test("schema has the learnings table with RLS and an own-rows policy", () => {
    const SCHEMA = readFileSync(join(import.meta.dirname, "..", "..", "supabase", "schema.sql"), "utf8");
    assert.match(SCHEMA, /create table if not exists learnings \(/);
    assert.match(SCHEMA, /alter table learnings enable row level security;/);
    assert.match(SCHEMA, /create policy "own rows" on learnings/);
  });
  test("every learnings mutation mirrors persistLearning; hydration merges by id", () => {
    const STORE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");
    assert.equal((STORE.match(/persist\.mirror\(\(\) => persist\.persistLearning\(/g) ?? []).length, 3);
    assert.match(STORE, /fetchLearningsStrict\(userId\)/);
    assert.match(STORE, /for \(const l of dbLearnings\) \{/);
    assert.match(STORE, /if \(existing\.removedByUser && !l\.removedByUser\) continue;/);
    const PERSIST = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "persist.ts"), "utf8");
    assert.match(PERSIST, /sbUpsert\("learnings", \[/);
    assert.match(PERSIST, /sbSelectStrict\(\s*"learnings",/);
  });
});
