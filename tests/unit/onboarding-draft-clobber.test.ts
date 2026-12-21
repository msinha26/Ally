/* PM report 2026-12-20: "User had answered question till question 9 'On
   weekends I like to ...', was typing answer to question 10, and the user
   was suddenly navigated to a blank 'What is your name?' screen."
 
   "On weekends I like to" is guided sentence 9 inside Tell Me About
   Yourself, so this was minutes of answers, gone, and the flow back at
   question 1 of 31.
 
   The screen has exactly ONE code path that can put `i` at 0 with no
   answers: the mount-time hydrate that applies the server's copy of the
   draft. It applied it from inside an async `.then` that never re-checked
   anything - not whether the person had answered something while the
   request was in flight, and not whether the thing arriving held anything
   at all. Two defects met there:
 
     D1 the response was applied blind. Whenever it landed - 300ms or
        minutes later - setAnswers / setI overwrote whatever was on screen.
     D2 the save effect runs on mount too, and POSTed the page's EMPTY
        initial state before the hydrate had read anything. The server
        stores exactly what it is sent, so the good draft was replaced by
        an empty one - which is what made D1's late write *blank* rather
        than merely stale.
 
   Both are decided here, where a test can run them. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isEmptyDraft, mayHydrate, worthSaving } from "../../src/frontend/lib/onboardingDraft.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PAGE = readFileSync(join(root, "app", "onboarding", "page.tsx"), "utf8");
const ROUTE = readFileSync(join(root, "app", "api", "onboarding", "draft", "route.ts"), "utf8");

const EMPTY = { answers: {}, skipped: {}, i: 0 };
/* Where the person actually was: five questions answered and deep into the
   guided sentences. */
const LIVE = { answers: { name: "Meha", city: "Prayagraj" }, skipped: {}, i: 5 };
const SAVED = { answers: { name: "Meha" }, skipped: {}, i: 3 };

describe("an empty draft is recognised for what it is", () => {
  test("the page's own initial state is empty", () => {
    assert.equal(isEmptyDraft(EMPTY), true);
  });
  test("any answer, any skip, or any progress makes it non-empty", () => {
    assert.equal(isEmptyDraft(LIVE), false);
    assert.equal(isEmptyDraft({ answers: {}, skipped: { city: true }, i: 0 }), false);
    assert.equal(isEmptyDraft({ answers: {}, skipped: {}, i: 2 }), false);
  });
});

describe("a server draft is never applied over the person in front of us", () => {
  test("the reported bug: an empty server draft must never be applied", () => {
    /* This is the blank 'What is your name?' screen, exactly. */
    assert.equal(mayHydrate(EMPTY, LIVE), false, "it blanked nine answered sentences");
    assert.equal(mayHydrate(EMPTY, EMPTY), false, "and there is nothing in it to restore anyway");
  });

  test("a late response must not overwrite answers given while it was in flight", () => {
    assert.equal(mayHydrate(SAVED, LIVE), false,
      "the person has moved on since the request went out");
    assert.equal(mayHydrate(SAVED, { answers: {}, skipped: {}, i: 4 }), false,
      "progress alone is enough to mean do not touch");
    assert.equal(mayHydrate(SAVED, { answers: {}, skipped: { city: true }, i: 0 }), false);
  });

  test("but a genuine resume still works", () => {
    /* The whole point of the server copy: a closed browser, a fresh tab. */
    assert.equal(mayHydrate(SAVED, EMPTY), true);
  });

  test("no server draft, nothing to do", () => {
    assert.equal(mayHydrate(null, EMPTY), false);
  });
});

describe("the page never tells the server it has nothing", () => {
  test("an empty draft is not worth saving", () => {
    assert.equal(worthSaving(EMPTY), false,
      "the mount-time POST is what blanked the stored draft");
    assert.equal(worthSaving(LIVE), true);
  });
});

describe("the screen is wired to those decisions", () => {
  test("the hydrate asks before it applies", () => {
    assert.match(PAGE, /mayHydrate\(/, "the response is applied blind");
    assert.ok(!/setI\(typeof d\.draft\.i === "number" \? d\.draft\.i : 0\)/.test(PAGE),
      "the unguarded apply is gone");
  });

  test("it checks the LIVE state, not the state captured when it mounted", () => {
    /* The `.then` closes over the mount render's answers, which are empty by
       definition - reading those would re-introduce the bug. */
    assert.match(PAGE, /liveDraft\.current/,
      "the check must read a ref kept current, not a stale closure");
  });

  test("the save effect skips the empty mount state", () => {
    assert.match(PAGE, /worthSaving\(/, "the mount POST still blanks the server copy");
  });
});

describe("the server refuses to blank a draft it already holds", () => {
  test("an empty POST cannot replace stored answers", () => {
    /* Defence in depth: any tab, including a stale one, can send this. */
    assert.match(ROUTE, /worthSaving/,
      "the route must not store an empty draft over a non-empty one");
  });
});
