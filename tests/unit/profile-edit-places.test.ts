import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* The Edit screen's two place dropdowns ("Moved from", "Native place")
   must show the values the person gave in onboarding. The onboarding
   place picker offers the merged registry + baseline city list and even
   a typed town, while the edit dropdown's options are built from the
   417-city registry alone - so a stored value outside that registry had
   no matching <option>, the select fell back to "Not set yet", and the
   answer looked lost. */
const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/edit/page.tsx"), "utf8");

test("both place dropdowns prepopulate from the profile values", () => {
  assert.match(PAGE, /<PlaceSelect name="movedFrom" label="Moved from" value=\{p\.movedFrom \?\? ""\} \/>/);
  assert.match(PAGE, /<PlaceSelect name="nativePlace" label="Native place" value=\{p\.nativePlace \?\? ""\} \/>/);
  assert.match(PAGE, /defaultValue=\{value\}/, "the select starts on the stored value");
});

test("a stored value outside the registry list still gets its own option", () => {
  assert.match(PAGE, /const hasOwnOption = value === "" \|\| known\.has\(value\)/);
  assert.match(PAGE, /\{!hasOwnOption && <option value=\{value\}>\{value\}<\/option>\}/,
    "an unlisted onboarding answer is rendered as a selected option, not dropped to \"Not set yet\"");
});

test("the save action keeps accepting any real place, not only registry cities", async () => {
  const actions = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
  assert.match(actions, /return v === "" \|\| isRealPlace\(v\) \? v : undefined;/,
    "a baseline-only or typed town passes isRealPlace, so the retained value saves back");
});
