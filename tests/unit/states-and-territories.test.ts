/* PM 2026-12-14, two screens.

   "remove this - Ally keeps this for matching only. It reaches your
   summaries only if your own words say it."

   "Chandigarh isnt a state. yet it is sownn in state dropdown. fix it" */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { questionByKey } from "../../src/frontend/lib/onboarding.ts";
import { ALL_STATES, STATES_ONLY, UNION_TERRITORIES } from "../../src/frontend/lib/cities.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "onboarding", "page.tsx"), "utf8");

describe("the gender help line is gone", () => {
  test("the sentence is nowhere", () => {
    assert.equal(questionByKey("gender")!.help, undefined);
    assert.ok(!/Ally keeps this for matching only/.test(PAGE));
  });

  test("but the question is still treated as private", () => {
    /* Only the sentence was removed. The group and the private-note
       treatment are what actually keep it off a screen. */
    assert.equal(questionByKey("gender")!.group, "private");
    assert.equal(questionByKey("gender")!.privateNote, true);
  });
});

describe("states and union territories are not the same thing", () => {
  test("Chandigarh is a union territory, and is named as one", () => {
    assert.ok(UNION_TERRITORIES.includes("Chandigarh"));
    assert.ok(!STATES_ONLY.includes("Chandigarh"));
  });

  test("all eight are, and the twenty-eight states are not among them", () => {
    assert.equal(UNION_TERRITORIES.length, 8);
    assert.equal(STATES_ONLY.length, 28);
    for (const ut of ["Delhi", "Puducherry", "Ladakh", "Lakshadweep",
                      "Jammu and Kashmir", "Andaman and Nicobar Islands"])
      assert.ok(UNION_TERRITORIES.includes(ut), `${ut} is a union territory`);
  });

  test("NONE of them is dropped - a person in Chandigarh must be able to say so", () => {
    for (const place of [...STATES_ONLY, ...UNION_TERRITORIES])
      assert.ok(ALL_STATES.includes(place), `${place} must still be offerable`);
    assert.equal(ALL_STATES.length, STATES_ONLY.length + UNION_TERRITORIES.length);
  });

  test("the control says what it offers, and groups the two kinds", () => {
    assert.ok(PAGE.includes("State or union territory"), "the label was simply wrong");
    assert.ok(PAGE.includes('<optgroup label="States">'));
    assert.ok(PAGE.includes('<optgroup label="Union territories">'));
  });
});
