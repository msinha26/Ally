/* PM 2026-12-16, clarified same day: the housing section vanishing after the
   person set "find a house" DONE is CORRECT - having a place hides it. The
   gate is !hasPlace && stayLength is not short, and sliding the area step
   done sets hasPlace (store), which hides the card on Home.

   Run: node --test tests/unit/housing-section.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

const HOME = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");

beforeEach(() => {
  store.resetStore();
  const r = auth.createAccount({ email: `hs-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

describe("the housing section shows only while no place is found", () => {
  test("the gate is !hasPlace and a non-short stay", () => {
    assert.match(HOME, /\{!p\.hasPlace && p\.stayLength !== "short" && \(/,
      "the housing card renders only while the person is still looking");
  });

  test("sliding the area step done sets hasPlace, which hides the section", () => {
    const areaStep = store.db().planSteps.find((s) => s.contentItemId === "ci-area");
    assert.ok(areaStep, "the plan has an area step");
    assert.equal(store.profile().hasPlace, false);
    store.setPlanStep(areaStep.id, "done");
    assert.equal(store.profile().hasPlace, true, "done on the area step means a place is found");
  });
});
