/* Constitution rule 3 (PRD section 8): gender and age group are never
 * shown to anyone, moderators included. They live in private_attributes
 * and are never selected into a response.
 *
 * tests/README.md has cited `privacy.spec.ts` since the suite was first
 * written, and no such file existed. This is it, written the day the rule
 * was found to be broken: the database mirror wrote EVERY onboarding
 * answer key into `onboarding_answers` unfiltered, so gender and age_band
 * sat in a general table (verified against the live database 2026-12-06,
 * four rows across two users).
 *
 * Run: node --test tests/unit/privacy.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  PRIVATE_ANSWER_KEYS, answersSafeToMirror, isPrivateAnswerKey,
} from "../../src/frontend/lib/rules.ts";

const FRONTEND = resolve(import.meta.dirname, "..", "..", "src", "frontend");

describe("rule 3: the private answers are named, in code", () => {
  test("gender and age group are the private keys", () => {
    assert.deepEqual([...PRIVATE_ANSWER_KEYS].sort(), ["age_band", "gender"]);
  });
  test("the predicate answers for each, and only those", () => {
    assert.ok(isPrivateAnswerKey("gender"));
    assert.ok(isPrivateAnswerKey("age_band"));
    assert.equal(isPrivateAnswerKey("passion"), false);
    assert.equal(isPrivateAnswerKey("about_you"), false);
  });
});

describe("rule 3: a general table never receives them", () => {
  const answers = {
    name: "Shivangi", gender: "Woman", age_band: "25_34",
    passion: "cooking", about_you: "Weekends I like to read",
  };

  test("the filter drops gender and age group, and keeps everything else", () => {
    const safe = answersSafeToMirror(answers);
    assert.equal(safe.gender, undefined);
    assert.equal(safe.age_band, undefined);
    assert.equal(safe.name, "Shivangi");
    assert.equal(safe.passion, "cooking");
    assert.equal(safe.about_you, "Weekends I like to read");
  });

  test("no private key survives, whatever the answer set", () => {
    for (const k of Object.keys(answersSafeToMirror(answers))) {
      assert.equal(isPrivateAnswerKey(k), false, `${k} reached a general table`);
    }
  });

  /* A wiring pin: the mirror must route through the rule, not hand-roll
     its own list, so adding a private question cannot miss the filter. */
  test("the onboarding-answers mirror routes through the rule", () => {
    const src = readFileSync(resolve(FRONTEND, "lib", "persist.ts"), "utf8");
    assert.match(
      src,
      /rules\.answersSafeToMirror\(answers\)/,
      "persistOnboardingAnswers no longer filters through rules.answersSafeToMirror",
    );
  });

  /* The schema has no private_attributes table, so there is nowhere these
     two legitimately belong in the mirror yet. Until there is, the only
     correct behaviour is to not write them at all. */
  test("the schema still has no general column for either", () => {
    const sql = readFileSync(resolve(FRONTEND, "..", "..", "supabase", "schema.sql"), "utf8");
    const profiles = /create table if not exists profiles \(([\s\S]*?)\n\);/.exec(sql)![1];
    assert.doesNotMatch(profiles, /\bgender\b/);
    assert.doesNotMatch(profiles, /\bage_band\b/);
  });
});
