/* PM 2026-12-13, verbatim: "I think we should not have those chips because
   they occupy a lot of space. We can have like the moment user lands on
   this page, the first question should be typed in a good font, and the
   cursor should keep blinking in the next line for the user to either type
   or the user to speak. If the user chooses to speak, then his words should
   appear speech to text in the text box, and one question at a time. And
   after the user has stopped typing or the user has stopped speaking for
   say 3 seconds, the next question should appear, and the text box should
   be, its height should be increased a bit. And when more questions appear
   and the screen is kind of full, then the screen should kind of gently
   scroll up so that newer questions can appear to the user." */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLARIFYER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "onboarding", "page.tsx"), "utf8");

describe("Tell Me About Yourself is guided, one starter at a time", () => {
  test("the chip row is gone", () => {
    assert.ok(!PAGE.includes("ABOUT_YOU_CHIPS.filter"), "the static chip row still renders");
    assert.ok(!/Add "\$\{c\.label\}" to your answer/.test(PAGE), "a chip button survives");
  });

  test("the first starter is typed the moment they land", () => {
    assert.ok(PAGE.includes("setRevealed(1)"), "the first starter reveals on arrival");
    assert.ok(PAGE.includes("typeStarter"), "and it is typed, not pasted");
  });

  test("an ANSWERED sentence settles, then the next arrives", () => {
    assert.match(PAGE, /const SETTLE_MS = 10000;/,
      "ten seconds after the last character (PM 2026-12-13, down from thirty)");
    assert.ok(PAGE.includes("if (quietFor < SETTLE_MS) return;"),
      "measured from the last input");
  });

  test("an UNANSWERED sentence waits, forever, and nothing is written into it", () => {
    /* PM 2026-12-13, superseding the ten-second rule of earlier that day:
       "by default, there will be no response added. Remove that. The
       cursor will keep blinking. There will be no new question given to
       the user if the user has not answered the current sentence." */
    assert.ok(PAGE.includes("if (!answered) return;"), "it holds on the same sentence");
    const bare = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/NO_RESPONSE_TEXT|NO_RESPONSE_MS|autoFilled/.test(bare),
      "the auto-filled marker is gone from the code, not just unused");
    assert.ok(!/"no response"/.test(bare), "and nothing writes that string any more");
  });

  test("the caret blinks after the three dots, so waiting is visible", () => {
    assert.ok(PAGE.includes("caretToEnd"), "the caret is placed deliberately");
    assert.ok(PAGE.includes("el.setSelectionRange(el.value.length, el.value.length)"),
      "after the dots, at the end");
    assert.ok(PAGE.includes("el.focus({ preventScroll: true })"),
      "and focused, or the blink is positioned but invisible");
    assert.ok(/clicked into the middle of an earlier line/.test(PAGE),
      "placed only when a starter arrives, never on every keystroke");
  });

  test("the first starter is typed ONCE, even under StrictMode", () => {
    /* PM report 2026-12-13: the box opened with a stray "1" on its own
       line above "1. I moved or will move to Mamit because ...".
       StrictMode invokes an effect twice in development and `revealed`
       has not flushed by the second call, so both ran and two
       typewriters interleaved. A ref is checked and set synchronously,
       which state cannot be. */
    assert.ok(PAGE.includes("if (firstTyped.current) return;"), "the second invocation is a no-op");
    assert.ok(PAGE.includes("firstTyped.current = true;"), "set synchronously, before any await");
    assert.ok(PAGE.includes("firstTyped.current = false;"), "and cleared on leaving, so it can run again");
  });

  test("Next waits until every sentence is answered (PM 2026-12-13)", () => {
    assert.ok(PAGE.includes("const guidedComplete ="), "the screen knows when it is finished");
    assert.ok(PAGE.includes("guidedAnswered >= starters.length"), "every sentence, not just the last");
    assert.ok(PAGE.includes("(!guided || guidedComplete)"), "and Next is gated on it");
    assert.ok(PAGE.includes("const canPassEmpty = false;"), "PM 2026-12-24: the empty-pass route is closed for every question, guided screen included");
  });

  test("the progress moves with the sentences, not the wired question", () => {
    /* "The milestone is stuck at 6/32 while only 17 sentences are
       prompted" - it was counting wired questions, and all seventeen
       sentences live inside question six. */
    assert.ok(PAGE.includes("guidedAnswered / starters.length"), "the bar gains a fraction per sentence");
    assert.ok(PAGE.includes("sentence ${Math.min(revealed, starters.length)} of ${starters.length}"),
      "and the caption names what is actually moving");
  });

  test("each line is numbered and ends in three dots (PM attachment)", () => {
    assert.ok(PAGE.includes("`${index + 1}. ${aboutYouSeed(seed, answers)}...`"),
      "1. I moved or will move to Mamit because ...");
    assert.ok(PAGE.includes("guidedLine("), "built in one place");
    const uses = (PAGE.match(/guidedLine\(/g) ?? []).length;
    assert.ok(uses >= 3,
      `typed, compared and advanced through the same builder, found ${uses}`);
  });

  test("the live prompt carries the same rule", () => {
    const live = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "prompts", CLARIFYER_PROMPT), "utf8").replace(/\s+/g, " ");
    /* The rule survives the marker's retirement, because the SHAPE it
       guards against is still produced: a line that stops at its dots. */
    assert.ok(live.includes("A LINE WITH NOTHING AFTER THE DOTS WAS NOT ANSWERED"),
      "an unfilled line must not be read as an answer");
    assert.ok(live.includes("Pin nothing for it, say nothing about it, never quote it back"));
    assert.ok(live.includes("it no longer does (the line now simply waits)"),
      "and the prompt must not describe behaviour the app no longer has");
  });

  test("THE 2026-12-13 BUG: nothing times out while the person is speaking", () => {
    /* The screenshot: five starters stamped "no response" while she was
       mid-sentence on four of them. A spoken answer produces NO onChange
       at all - nothing touches the box between tapping the mic and the
       transcript landing - so the idle clock ran straight through the
       speech and the ten-second timer fired again and again. */
    assert.ok(PAGE.includes('micPhase.current === "recording" || micPhase.current === "transcribing"'),
      "the sequence must hold still while the mic is live");
    const at = PAGE.indexOf('micPhase.current === "recording"');
    const block = PAGE.slice(at, at + 220);
    assert.ok(block.includes("lastInputAt.current = Date.now()"),
      "and the clock must restart, not merely pause");
    assert.ok(block.includes("return;"), "nothing is written down as a non-answer meanwhile");
  });

  test("the screen actually asks the mic for its phase", () => {
    assert.ok(PAGE.includes("onPhaseChange={(phase) => {"),
      "MicButton always reported this; no screen had ever asked");
    assert.ok(PAGE.includes("micPhase.current = phase;"));
  });

  test("every mic phase is reported, or the sequence would freeze", () => {
    const mic = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "components", "MicButton.tsx"), "utf8");
    assert.ok(mic.includes("useEffect(() => { notify.current?.(phase); }, [phase]);"),
      "driven from the phase itself, so a new transition cannot go unreported");
    const bare = mic.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/onPhaseChange\?\.\("/.test(bare),
      "no hand-written call may survive beside it - that is how idle and the "
      + "four error paths came to be missed, which would strand a caller "
      + "waiting for an idle that never arrives");
  });

  test("the marker is not treated as something the person said", () => {
    const clarify = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "clarify.ts"), "utf8");
    assert.ok(clarify.includes('const NO_RESPONSE = "no response";'),
      "a field holding it would put 'no response' on their profile");
    assert.ok(clarify.includes("out.toLowerCase() === NO_RESPONSE"), "so it is dropped");
  });

  test("speaking counts as input, so a starter never lands mid-sentence", () => {
    const at = PAGE.indexOf("onTranscript");
    const block = PAGE.slice(at, at + 500);
    assert.ok(block.includes("lastInputAt.current = Date.now()"),
      "without this the timer runs while they talk");
  });

  test("typing into the box also resets the wait", () => {
    /* Pinned as BEHAVIOUR, not as one spelling: the handler grew a guard
       on 2026-12-14 ("USER CANT DELETE / EDIT ANY OF THE SENTENCE
       STARTERS"), so the old single-line form no longer exists. What
       must hold is that an accepted edit stamps the idle clock and
       stores the text. */
    /* The GUIDED box specifically - the page has more than one textarea,
       and only this one carries the starter guard. */
    const handler = /onChange=\{\(e\) => \{(?:(?!onChange)[\s\S])*?starterKept[\s\S]*?\n                  \}\}/.exec(PAGE)?.[0] ?? "";
    assert.ok(handler, "the guided box's change handler must be findable");
    assert.ok(handler.includes("lastInputAt.current = Date.now()"),
      "typing must reset the wait before the next sentence appears");
    assert.ok(handler.includes("setDraft(next)"), "and the text must be stored");
  });

  test("the box grows and keeps the newest line in view", () => {
    assert.ok(PAGE.includes("el.style.height = `${Math.min(el.scrollHeight, 420)}px`"),
      "its height increases with what is in it, up to a cap");
    /* It follows the live line only when the caret is ALREADY at the end.
       Scrolling unconditionally (the form until 2026-12-20) snapped anyone
       who had clicked back into an earlier sentence down to the last one on
       every keystroke, so an earlier line could not be edited in view. */
    assert.ok(PAGE.includes("el.scrollTop = atEnd ? el.scrollHeight : keepScroll"),
      "it must follow the live line only when the caret is at the end");
    assert.ok(/const atEnd = !hasFocus/.test(PAGE), "and something must decide that");
  });

  test("a conditional starter is never typed when it does not apply", () => {
    assert.ok(PAGE.includes("starters = useMemo"), "the list is computed");
    assert.ok(/!c\.onlyWhen \|\| c\.onlyWhen\(answers\)/.test(PAGE),
      "who is coming with me, and where I live now, are decided before typing");
  });

  test("the person can still see how much is left", () => {
    assert.ok(PAGE.includes("of ${starters.length}"),
      "a guided flow hides what a chip row showed for free");
    assert.ok(PAGE.includes('aria-live="polite"'), "and a screen reader is told");
  });

  test("the typing never overwrites what the person wrote", () => {
    assert.ok(PAGE.includes("setDraft((d) => d + ch)"),
      "each character is APPENDED, so a mid-typing edit survives");
  });

  test("reduced motion gets the starter at once, not letter by letter", () => {
    assert.match(PAGE, /prefers-reduced-motion: reduce/);
  });

  test("what is STORED is unchanged - one answer in the person's own words", () => {
    /* The starters go into the box, exactly as the chips put them there,
       so the clarify call and the profile see the same shape as before. */
    assert.ok(PAGE.includes("what is stored is unchanged"),
      "the reasoning is recorded at the site");
  });
});

test("starters stay bold in voice mode: boldStarters matches by content, not line index (PM 2026-12-18)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.match(page, /prefixes\.find\(\(pre\) => line\.startsWith\(pre\)\)/,
    "a line is matched against ANY revealed prefix, so a spoken transcript line cannot unbold the starters");
  assert.ok(!/const p = prefixes\[i\];/.test(page), "no line-index matching remains");
});

test("the Tell Me About Yourself help text is crisp: the sentence count, type or mic, 10-second wait, correct answers (PM 2026-12-18)", () => {
  const ob = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/onboarding.ts"), "utf8");
  const m = ob.match(/export const ABOUT_YOU_HELP =([\s\S]*?);/);
  assert.ok(m);
  const text = eval(`(${m[1]})`) as string;
  /* 17 -> 16 on 2026-12-20: the native-place starter left this round for a
     wired question of its own, asked just after "Where did you move from?". */
  assert.match(text, /16 short sentences, one at a time/);
  assert.match(text, /type it, or tap the mic and speak it/);
  assert.match(text, /wait about 10 seconds/i);
  assert.match(text, /Answer, wait 10 seconds, next sentence/);
  assert.match(text, /more correct and detailed/);
  assert.match(text, /won't ask again/);
  assert.ok(!text.includes("Whatever you'd tell someone"), "old wording gone");
});

test("a previously answered line stays editable after voice input - keepsStarters is content-based (PM 2026-12-18)", () => {
  /* Moved to lib/guided-caret.ts on 2026-12-20, where the arithmetic is run
     by a test rather than grepped. The rule is unchanged. */
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/guided-caret.ts"), "utf8");
  assert.match(page, /return starters\.every\(\(pre\) => lines\.some\(\(l\) => l\.startsWith\(pre\)\)\);/,
    "a starter is kept when some line starts with it, wherever the spoken lines shifted it");
  assert.ok(!/lines\[i\]!?\.startsWith\(pre\)/.test(page), "no index-based starter check remains");
});

test("guided starters have a readable gap between sentences - backdrop and textarea share lineHeight 2.1 (PM 2026-12-18)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  /* "Share" is now structural, not a coincidence of two matching literals:
     since 2026-12-20 both layers spread one GUIDED_TEXT object, so the gap
     cannot be changed for one of them alone. See guided-backdrop-align. */
  assert.match(page, /const GUIDED_TEXT = \{[\s\S]*?lineHeight: 2\.1/);
  assert.equal((page.match(/\.\.\.GUIDED_TEXT/g) ?? []).length, 2,
    "the backdrop and the guided textarea both take the shared metrics");
  assert.ok(!/lineHeight: (guided \? )?1\.7/.test(page), "the cramped 1.7 is gone");
});

test("every starter starts after a blank line - join() uses a double newline (PM 2026-12-18)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.match(page, /const join = \(d: string\) => \(d\.trim\(\) \? `\$\{d\.replace\(\/\\s\+\$\/, ""\)\}\\n\\n` : ""\);/,
    "a new starter is appended after an empty line, so all questions are visually separated");
});

test("the caret rests after the THIRD dot of every starter (PM 2026-12-18)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  /* every starter line ends with exactly three dots */
  assert.match(page, /guidedLine = useCallback\(\s*\(index: number, seed: string\) => `\$\{index \+ 1\}\. \$\{aboutYouSeed\(seed, answers\)\}\.\.\.`,/,
    "guidedLine appends exactly '...' to the seed");
  /* the resting caret goes to the very end of the box - after the third dot */
  assert.match(page, /el\.setSelectionRange\(el\.value\.length, el\.value\.length\)/);
  /* and a refused edit rests the caret at the end of the starter prefix, i.e.
     after its dots - taken from the starter on THAT line, not from want[i].
     Indexing by line number read sentence 3's starter for sentence 2's line
     once blank separators and spoken transcripts started shifting the
     indices, and threw the caret past the person's own first character. */
  const caretLib = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/guided-caret.ts"), "utf8");
  assert.match(caretLib, /const floor = pre \? Math\.min\(at \+ pre\.length, end\) : at;/);
  assert.ok(!/want\[i\]/.test(caretLib), "no starter is looked up by line index");
});

test("no 'N of 17 answered' line above the mic - the milestone already shows the count (PM 2026-12-18)", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  assert.ok(!page.includes("answered.`}"), "the count line is gone");
  assert.ok(!/of \$\{starters\.length\} answered/.test(page), "no N-of-M text remains");
  assert.match(page, /That's everything Ally wanted to ask/, "only the completion sentence stays");
});
