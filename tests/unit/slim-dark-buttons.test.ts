/* PM 2026-12-24: "Make the EDIT and SAVE buttons on the profile, setting,
   plan and rhythm screens slightly thinner vertically and black in color
   like the KYC button. DO NOT CHANGE THE HORIZONTAL WIDTH OF THE SAVE AND
   EDIT BUTTONS." The KYC button is .st-btn.st-btn-dark (dark --st-ink,
   white text). One shared class, .btn-slim-dark, carries the dark color and
   the slimmer 38px height; it is added alongside the existing button class
   so width (full-width .st-btn, minWidth/flex inline styles) is untouched. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");

const CSS = read("app/globals.css");
const PROFILE = read("app/(app)/profile/page.tsx");
const PROFILE_EDIT = read("app/(app)/profile/edit/page.tsx");
const PROFILE_EDIT_LIKES = read("app/(app)/profile/edit/likes/page.tsx");
const CONTROLS = read("app/(app)/me/Controls.tsx");
const PLAN_ROW = read("app/(app)/plan/PlanStepRow.tsx");
const SLOT_CARD = read("app/(app)/rhythm/SlotCard.tsx");
const ADD_SLOT = read("app/(app)/rhythm/AddSlot.tsx");

describe(".btn-slim-dark is the dark, slimmer EDIT/SAVE style", () => {
  test("black background, dark border, white text, 38px tall", () => {
    const block = CSS.match(/\.btn-slim-dark,[\s\S]*?\{[^}]+\}/);
    assert.ok(block, ".btn-slim-dark rule exists");
    assert.match(block[0], /background:\s*var\(--st-ink\)/);
    assert.match(block[0], /border:\s*1px solid var\(--st-ink\)/);
    assert.match(block[0], /color:\s*#ffffff/);
    assert.match(block[0], /height:\s*38px/);
    assert.match(block[0], /min-height:\s*38px/);
  });

  test("it pairs with every base button class so it wins over .st-btn too", () => {
    assert.match(CSS, /\.btn\.btn-slim-dark,/);
    assert.match(CSS, /\.btn2\.btn-slim-dark,/);
    assert.match(CSS, /\.st-btn\.btn-slim-dark \{/);
  });

  test("hover stays dark", () => {
    const hover = CSS.match(/\.btn-slim-dark:hover,[\s\S]*?\{[^}]+\}/);
    assert.ok(hover, ".btn-slim-dark:hover rule exists");
    assert.match(hover[0], /background:\s*#26262c/);
    assert.match(hover[0], /color:\s*#ffffff/);
  });

  test("it never sets a width, so horizontal width is unchanged", () => {
    const block = CSS.match(/\.btn-slim-dark,[\s\S]*?\{[^}]+\}/);
    assert.ok(block);
    assert.doesNotMatch(block[0], /width/);
  });
});

describe("profile screen EDIT buttons", () => {
  test("both Edit links are dark and slim but keep minWidth 100", () => {
    const matches = PROFILE.match(/className="btn2 btn-slim-dark" style=\{\{ minWidth: 100 \}\}>Edit/g);
    assert.equal(matches?.length, 2);
  });
});

describe("profile edit screens SAVE buttons", () => {
  test("both Save buttons are dark and slim", () => {
    assert.match(PROFILE_EDIT, /className="btn btn-slim-dark">Save</);
    assert.match(PROFILE_EDIT_LIKES, /className="btn btn-slim-dark">Save</);
  });
});

describe("settings screen SAVE buttons", () => {
  test("all three Save buttons in Controls are dark and slim, still full width via .st-btn", () => {
    const matches = CONTROLS.match(/className="st-btn btn-slim-dark">Save</g);
    assert.equal(matches?.length, 3);
  });
});

describe("plan screen SAVE button", () => {
  test("the per-task Save is dark and slim", () => {
    assert.match(PLAN_ROW, /className="btn2 btn-slim-dark"/);
  });
});

describe("rhythm screen EDIT and SAVE buttons", () => {
  test("SlotCard Edit and Save", () => {
    assert.match(SLOT_CARD, /className="btn2 btn-slim-dark"[\s\S]{0,160}Edit/);
    assert.match(SLOT_CARD, /className="btn btn-slim-dark"[\s\S]{0,60}Save</);
  });

  test("AddSlot Edit and Save", () => {
    assert.match(ADD_SLOT, /className="btn2 btn-slim-dark"[\s\S]{0,160}Edit/);
    assert.match(ADD_SLOT, /className="btn btn-slim-dark"[\s\S]{0,60}Save</);
  });
});
