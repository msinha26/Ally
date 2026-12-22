import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* The "Likes and dislikes" card has its own Edit, and that Edit opens a
   screen holding ONLY this section's fields (Likes, Never suggest) with
   their current values - not the whole /profile/edit form. */

const PROFILE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/page.tsx"), "utf8");
const LIKES_PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/edit/likes/page.tsx"), "utf8");
const ACTIONS = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");

describe("the Likes and dislikes card exposes Edit", () => {
  test("the card header carries an Edit link on its own row", () => {
    const card = /Likes and dislikes[\s\S]*?\n      <\/div>/.exec(PROFILE)?.[0] ?? "";
    assert.ok(card.includes('href="/profile/edit/likes"'), "Edit goes to the section's own screen");
    assert.ok(card.includes(">Edit</Link>"), "the control is the same Edit link the summary card uses");
  });

  test("the summary card's Edit still goes to the full form", () => {
    assert.match(PROFILE, /Summary at a glance[\s\S]*?href="\/profile\/edit"/);
  });
});

describe("the section's edit screen holds only the section's fields", () => {
  test("exactly two inputs: likes and neverSuggest", () => {
    const inputs = [...LIKES_PAGE.matchAll(/name="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(inputs.sort(), ["likes", "neverSuggest"]);
  });

  test("both fields prepopulate from the current values", () => {
    assert.match(LIKES_PAGE, /defaultValue=\{m\.interests\.join\(", "\)\}/);
    assert.match(LIKES_PAGE, /defaultValue=\{p\.absoluteNos\.join\(", "\)\}/);
  });

  test("the form posts to the dedicated likes action", () => {
    assert.match(LIKES_PAGE, /action=\{saveLikesAction\}/);
    assert.doesNotMatch(LIKES_PAGE, /saveProfileDetailsAction/,
      "the section screen never posts the whole-profile form");
  });
});

describe("saving the section touches only the section", () => {
  test("the action passes only likes and neverSuggest", () => {
    const action = /export async function saveLikesAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(action, "saveLikesAction exists");
    assert.match(action, /updateProfileDetails\(\{\s*likes: list\("likes"\),\s*neverSuggest: list\("neverSuggest"\),?\s*\}\)/);
  });

  test("the store accepts likes onto the user's interests", () => {
    assert.match(STORE, /likes\?: string\[\];/);
    assert.match(STORE, /if \(input\.likes !== undefined\) me\.interests = input\.likes;/);
  });
});
