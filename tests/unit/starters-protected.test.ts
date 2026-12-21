import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { check, parse } from "../../src/frontend/scripts/jsx-check.ts";
import { keepsStarters } from "../../src/frontend/lib/guided-caret.ts";

/* PM 2026-12-14, verbatim: "ENSURE THAT USER CANT DELETE / EDIT ANY OF
   THE SENTENCE STARTERS GIVEN MY SYSTEM. HE CAN ONLY DELETE OR EDIT TEXT
   THAT HE ENTERED AFTER 3 DOTS ..."

   The box is one plain textarea, so every character in it used to be the
   person's to change - the number, Ally's sentence and the three dots
   included. The logic that refuses such an edit is reimplemented here
   against the same rule the screen uses, so the behaviour is pinned and
   not just the wiring. */

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8",
);

/* The screen's own rule, imported rather than reimplemented. The local copy
   here had drifted: it still matched starters by LINE INDEX, which the screen
   stopped doing on 2026-12-18 when a spoken transcript and the blank line
   between sentence blocks began shifting those indices. A test that pins a
   rule must run the code that enforces it. */

const WANT = [
  "1. I moved or will move to Mamit because ...",
  "2. Coming with me (the people accompanying me) are ...",
];
const TYPED = `${WANT[0]} my husband got a job here\n${WANT[1]} my husband and kids`;

test("what the person typed after the dots is theirs to edit and delete", () => {
  /* Editing their own half, on either line. */
  assert.ok(keepsStarters(`${WANT[0]} a new job\n${WANT[1]} my husband and kids`, WANT));
  /* Deleting their own half back to nothing. */
  assert.ok(keepsStarters(`${WANT[0]}\n${WANT[1]}`, WANT));
  /* And a line past the last one revealed is entirely theirs. */
  assert.ok(keepsStarters(`${TYPED}\nanything at all`, WANT));
});

test("not one character of a starter can be changed", () => {
  const cases: Array<[string, string]> = [
    ["the number", `A. I moved or will move to Mamit because ... x\n${WANT[1]}`],
    ["Ally's sentence", `1. I moved to Mamit because ... x\n${WANT[1]}`],
    ["the three dots", `1. I moved or will move to Mamit because  x\n${WANT[1]}`],
    ["one dot of three", `1. I moved or will move to Mamit because .. x\n${WANT[1]}`],
    ["text inserted before the number", ` 1. I moved or will move to Mamit because ...\n${WANT[1]}`],
    ["a whole line deleted", WANT[0]!],
    ["every line deleted (select all, type)", "hello"],
    ["a second line's starter", `${WANT[0]}\n2. Coming with me are ...`],
  ];
  for (const [what, attempt] of cases)
    assert.equal(keepsStarters(attempt, WANT), false, `${what} must be refused`);
});

test("the screen refuses the edit AND puts the textarea back", () => {
  /* A controlled textarea that simply does not call setDraft keeps the
     rejected edit in the DOM - React re-renders nothing when state does
     not change - so the node has to be restored by hand. */
  assert.match(PAGE, /if \(guided && !typing\.current && !starterKept\(next\)\) \{/);
  assert.match(PAGE, /el\.value = current;/);
  /* And the PERSON is put back too. A refused edit changed nothing, so the
     caret - and any selection they had - returns to where it was, clamped
     only if it sat inside a starter. Until 2026-12-20 the caret was
     recomputed from el.selectionStart, an offset into the string being
     thrown away, and every refusal collapsed the selection. */
  assert.match(PAGE, /el\.setSelectionRange\(backStart, backEnd\)/);
  assert.match(PAGE, /const was = caretBefore\.current/);
  assert.ok(PAGE.includes('el.addEventListener("beforeinput", snap)'),
    "the pre-edit caret must be captured before the DOM changes under it");
  /* A refused keystroke is not a typed character, so it must not restart
     the idle timer that reveals the next sentence. */
  const handler = /onChange=\{\(e\) => \{[\s\S]*?\n                  \}\}/.exec(PAGE)![0];
  assert.ok(handler.indexOf("return;") < handler.indexOf("lastInputAt.current = Date.now()"),
    "the idle clock must only advance on an accepted edit");
});

test("Ally writing the next starter is not treated as the person editing", () => {
  assert.ok(PAGE.includes("!typing.current"), "the animation must be exempt from the guard");
});

/* The guard's own comment contains an apostrophe, and that broke the
   predev JSX gate: its attribute-expression scanner read the apostrophe
   in a COMMENT as the start of a string and reported a syntax error on a
   file the real TypeScript parser called clean. A false positive in a
   build gate stops the build on correct code, so it is a defect in the
   gate. */
test("the JSX counter is not fooled by an apostrophe inside a comment", async () => {
  const src = [
    "export const A = () => (",
    "  <textarea",
    "    onChange={(e) => {",
    "      /* one of Ally's starters, and it isn't editable */",
    "      go(e);",
    "    }}",
    "  />",
    ");",
  ].join("\n");
  assert.equal(await parse(src, "sample.tsx"), null, "the real parser must call this clean");
  assert.equal(check(src), null, "and the counter must agree, rather than failing the build");
});
