/* The guided answer box's caret arithmetic.
 *
 * PM 2026-12-14 set the rule these functions serve: "ENSURE THAT USER CANT
 * DELETE / EDIT ANY OF THE SENTENCE STARTERS GIVEN MY SYSTEM. HE CAN ONLY
 * DELETE OR EDIT TEXT THAT HE ENTERED AFTER 3 DOTS ..."
 *
 * Until now the guard lived inside the page component and was pinned only by
 * grepping the source, so its arithmetic was never run by a test. Two changes
 * then broke it unnoticed:
 *
 *   - the blank line between sentence blocks (2026-12-18), and
 *   - a spoken transcript landing as its own line,
 *
 * both of which shift LINE INDICES. `boldStarters` and `keepsStarters` were
 * moved to content matching for exactly that reason; the caret clamp was left
 * indexing `want[i]` by line number, so on a box with blank separators the
 * floor for sentence 2's line was computed from sentence 3's starter.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { clampCaret, keepsStarters } from "../../src/frontend/lib/guided-caret.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "onboarding", "page.tsx"), "utf8");

/* Three revealed starters, in the real shape `N. <seed>...`. The second is
   deliberately SHORTER than the third, which is what made the index bug
   overshoot rather than merely wobble. */
const STARTERS = [
  "1. I moved or will move to Prayagraj because ...",
  "2. I am ...",
  "3. The people I would most like to meet here are ...",
];

/* What the box actually holds: a blank line between every sentence block
   (PM 2026-12-18), so line indices and starter indices no longer agree. */
const TEXT = [
  `${STARTERS[0]}work`,
  "",
  `${STARTERS[1]}28 and new in town`,
  "",
  STARTERS[2],
].join("\n");

const startOf = (s: string) => TEXT.indexOf(s);

describe("clampCaret keeps the caret out of Ally's words and nowhere else", () => {
  test("the floor comes from the starter on THAT line, not from want[lineIndex]", () => {
    /* The legal resting place: immediately after sentence 2's three dots. */
    const afterDots = startOf(STARTERS[1]!) + STARTERS[1]!.length;
    assert.equal(clampCaret(TEXT, afterDots, STARTERS), afterDots,
      "the caret was dragged off the first character the person owns");
  });

  test("a caret inside the person's own answer is left exactly where it is", () => {
    const inAnswer = startOf(STARTERS[1]!) + STARTERS[1]!.length + 3;
    assert.equal(clampCaret(TEXT, inAnswer, STARTERS), inAnswer,
      "a refused keystroke threw the caret to the end of their own sentence");
  });

  test("a caret inside a starter is pushed to just after its dots", () => {
    const inStarter = startOf(STARTERS[1]!) + 4;
    assert.equal(clampCaret(TEXT, inStarter, STARTERS),
      startOf(STARTERS[1]!) + STARTERS[1]!.length);
  });

  test("the first line still floors at its own starter", () => {
    assert.equal(clampCaret(TEXT, 5, STARTERS), STARTERS[0]!.length);
    assert.equal(clampCaret(TEXT, STARTERS[0]!.length + 2, STARTERS),
      STARTERS[0]!.length + 2);
  });

  test("a blank separator line is not a starter line", () => {
    const blank = startOf(STARTERS[0]!) + STARTERS[0]!.length + 4 + 1; // after "work\n"
    assert.equal(clampCaret(TEXT, blank, STARTERS), blank);
  });

  test("a spoken transcript line is the person's own, start to end", () => {
    /* The transcript lands as its own line and shifts every later line down -
       the case that broke index matching for boldStarters. */
    const spoken = [
      `${STARTERS[0]}work`,
      "i came here for the job and my sister is here too",
      `${STARTERS[1]}28`,
    ].join("\n");
    const lineStart = spoken.indexOf("i came here");
    for (const off of [0, 1, 10, "i came here for the job and my sister is here too".length]) {
      assert.equal(clampCaret(spoken, lineStart + off, STARTERS), lineStart + off,
        `the caret could not rest at offset ${off} of a line the person spoke`);
    }
  });

  test("lines past the revealed starters are free", () => {
    const extra = `${TEXT}\nsomething of my own`;
    const at = extra.indexOf("something of my own");
    assert.equal(clampCaret(extra, at, STARTERS), at);
    assert.equal(clampCaret(extra, at + 4, STARTERS), at + 4);
  });

  test("with no starters revealed nothing is clamped", () => {
    assert.equal(clampCaret(TEXT, 3, []), 3);
    assert.equal(clampCaret(TEXT, 0, []), 0);
  });

  test("a caret past the end of the text lands on the end", () => {
    assert.equal(clampCaret(TEXT, TEXT.length + 50, STARTERS), TEXT.length);
  });
});

describe("keepsStarters refuses an edit that touches Ally's words", () => {
  test("every starter still at the head of some line is kept", () => {
    assert.equal(keepsStarters(TEXT, STARTERS), true);
    assert.equal(keepsStarters(`${TEXT} and more`, STARTERS), true);
  });

  test("a starter edited away is refused", () => {
    assert.equal(keepsStarters(TEXT.replace("2. I am ...", "2. I am"), STARTERS), false);
    assert.equal(keepsStarters(TEXT.replace("1. I moved", "1. I move"), STARTERS), false);
  });

  test("a line joined onto the one above is refused", () => {
    assert.equal(keepsStarters(TEXT.replace("work\n\n2.", "work2."), STARTERS), false);
  });

  test("a transcript line between two starters is kept", () => {
    const spoken = [`${STARTERS[0]}work`, "spoken words", STARTERS[1], STARTERS[2]].join("\n");
    assert.equal(keepsStarters(spoken, STARTERS), true);
  });
});

describe("the page uses the caret the person had BEFORE the refused edit", () => {
  test("the pre-edit selection is snapshotted on beforeinput", () => {
    assert.ok(PAGE.includes("beforeinput"),
      "nothing captures the caret before the DOM changes");
    assert.ok(/caretBefore/.test(PAGE), "no pre-edit caret is remembered");
  });

  test("the clamp is no longer fed a post-edit offset", () => {
    assert.ok(!PAGE.includes("clampCaret(current, el.selectionStart)"),
      "clampCaret is still mixing an old string with a new offset");
  });

  test("a refused edit restores the whole selection, not just a caret", () => {
    assert.ok(/setSelectionRange\(\s*backStart,\s*backEnd/.test(PAGE),
      "a refused edit still collapses the person's selection");
  });
});

describe("editing an earlier line does not yank the view to the bottom", () => {
  test("the scroll-to-bottom is conditional", () => {
    assert.ok(!/\n\s*el\.scrollTop = el\.scrollHeight;\n/.test(PAGE),
      "every keystroke still scrolls the box to the end");
    assert.ok(/atEnd/.test(PAGE), "nothing decides whether the caret is at the end");
  });

  test("the scroll position survives the auto-height measurement", () => {
    assert.ok(/keepScroll/.test(PAGE),
      "setting height to auto can reset scrollTop and nothing puts it back");
  });
});
