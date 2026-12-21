/* PM 2026-12-21, verbatim:

     "Update the instruction when user click 'speak instead'. Here we
      need to inform user that he needs to speak answer to the question
      that is visible. then he had to press the button - 'stop
      listening'. after 10 seconds, another question will be posted ..
      he needs to press 'speak instead' and speak his answer .. he needs
      to do that for all the questions asked. speak answer to one
      question visible on the screen at a time."
     "NOTE: message visible to user when he chooses 'speak instead' will
      be visible when the user chooses to type the answer."

   One set of instructions was doing for both, and it describes TYPING:
   "type it, or tap the mic and speak it ... stop and wait about 10
   seconds". Typing has no button to press when you have finished and no
   second tap to start the next one, so somebody who spoke their first
   answer and then waited was waiting for something that only happens
   once the mic is stopped.

   So there are two, and the one on screen follows what the person
   chose. The typed text is unchanged - that is the NOTE above.

   Run: node --test tests/unit/about-you-spoken-help.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ABOUT_YOU_HELP, ABOUT_YOU_HELP_SPOKEN, questionByKey } from "../../src/frontend/lib/onboarding.ts";

const at = (...p: string[]) => join(import.meta.dirname, "..", "..", ...p);
const PAGE = readFileSync(at("src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
const MIC = readFileSync(at("src", "frontend", "components", "MicButton.tsx"), "utf8");

describe("the spoken round has its own instructions", () => {
  test("it says to speak the sentence ON SCREEN, one at a time", () => {
    assert.match(ABOUT_YOU_HELP_SPOKEN, /Speak your answer to the sentence on the screen/);
    assert.match(ABOUT_YOU_HELP_SPOKEN, /that one only, one at a time/);
  });

  test("it names the button to press when they have finished", () => {
    assert.match(ABOUT_YOU_HELP_SPOKEN, /press “Stop listening”/);
  });

  test("the ten seconds, and then the SECOND tap the typed version never needed", () => {
    assert.match(ABOUT_YOU_HELP_SPOKEN, /Wait about 10 seconds and Ally types the next sentence/);
    assert.match(ABOUT_YOU_HELP_SPOKEN, /press “Speak instead” again and speak that answer/);
  });

  test("and that the loop runs for every sentence", () => {
    assert.match(ABOUT_YOU_HELP_SPOKEN, /Repeat that for all 16 sentences/);
  });

  test("it still says the answers are editable before Next", () => {
    assert.match(ABOUT_YOU_HELP_SPOKEN, /read them back and edit anything before you press Next/);
  });

  test("and keeps the line about detail that the typed version has", () => {
    for (const text of [ABOUT_YOU_HELP, ABOUT_YOU_HELP_SPOKEN])
      assert.match(text, /the better Ally's recommendations for you will be/);
  });
});

describe("EVERY CONTROL IT NAMES IS ON THE SCREEN", () => {
  /* An instruction that names a button is only followable if the button
     says that. "Listening - tap to stop" was renamed to match - it also
     reads as the action the press performs. */
  test("\"Stop listening\" and \"Speak instead\" are the real labels", () => {
    for (const label of ["Stop listening", "Speak instead"]) {
      assert.ok(MIC.includes(label), `the mic button has no "${label}"`);
      assert.ok(ABOUT_YOU_HELP_SPOKEN.includes(label), `the help never names "${label}"`);
    }
  });

  test("the old wording is gone, so the two cannot disagree", () => {
    /* Comments stripped: the note above the rename quotes the old label. */
    assert.ok(!/Listening - tap to stop/.test(MIC.replace(/\/\*[\s\S]*?\*\//g, "")));
  });
});

describe("which one is shown follows what the person chose", () => {
  test("THE NOTE: typing keeps the text it always had, unchanged", () => {
    assert.equal(questionByKey("about_you")!.help, ABOUT_YOU_HELP);
    assert.match(ABOUT_YOU_HELP, /type it, or tap the mic and speak it/);
  });

  test("tapping Speak instead switches the line", () => {
    assert.match(PAGE, /const help = q\.key === "about_you" && spoken \? ABOUT_YOU_HELP_SPOKEN : q\.help;/);
    assert.match(PAGE, /if \(phase === "recording"\) setSpoken\(true\);/);
  });

  test("it is STATE, not the ref - a ref would not re-render the line", () => {
    assert.match(PAGE, /const \[spoken, setSpoken\] = useState\(false\);/);
  });

  test("and the swap is announced, for somebody not watching that corner", () => {
    assert.match(PAGE, /aria-live="polite">\{help\}<\/p>/);
  });

  test("no other question is affected", () => {
    assert.match(PAGE, /q\.key === "about_you" && spoken/,
      "the swap is scoped to the one question that has a mic");
  });
});
