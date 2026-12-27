import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/* PM 2026-12-16: "Save must only be visible if the user has edited anything
   in the textbox" - the profile's private-summary card renders Save only
   once the textarea's text differs from what was loaded. */
const SRC = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/PrivateSummaryForm.tsx"), "utf8");

test("the private summary form tracks edits and gates Save on them", () => {
  assert.match(SRC, /const \[dirty, setDirty\] = useState\(false\)/,
    "dirty starts false: an untouched textbox shows no Save");
  assert.match(SRC, /onInput=\{\(e\) => setDirty\(e\.currentTarget\.value !== summary\)\}/,
    "any change away from the loaded text marks the box dirty");
  assert.match(SRC, /\{dirty && \(/, "Save renders only when dirty");
  assert.match(SRC, />\s*Save\s*</, "the gated control is the Save button");
});

test("the profile page uses the gated form, not an always-on Save", () => {
  const page = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/profile/page.tsx"), "utf8");
    /* 2026-12-28: the form is also handed savedAt, for the "Updated:
       {date time}" pill beside "Private to you". What this test is about
       is unchanged - the page renders the GATED client form and does not
       wire the action itself. */
  assert.match(page, /<PrivateSummaryForm summary=\{p\.summaryPrivate\} savedAt=\{[^}]+\} \/>/);
  assert.doesNotMatch(page, /savePrivateSummaryAction/,
    "the page itself no longer wires the action - the client form owns it");
});
