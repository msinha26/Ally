/* PM 2026-12-21, verbatim:

     "Ally does not help in getting job or singing a song etc. Ally can
      only help with tasks / actions needed to settle in the city.
        * Ally can provide information about the city (e.g. Ally chatbot
          on homepage)
        * Ally can share publicly available housing links
        * Ally provides a platform to connect with locals for help
        * Ally provides information about places nearby so that you get
          your needs met - essentials / non-essentials / events nearby
        * Ally can help you setup a routine in the new city
      Hence, Rephrase the selection chips carefully and meaningfully."

     "Remove text box and add button. Instead give option to the user to
      select 'Other' chip and when the user enters value in it and saves,
      system runs validation in backend to check whether this is a valid
      request or not and whether Ally can accommodate the request or not."

   It came from a live profile, whose looking_for read:

     Help me set up - house, wifi, the basics | Help me find company for
     errands | Help me get a job | help me sing a song

   Three faults in one answer. The first chip PROMISED to set up
   somebody's wifi. The last two were typed into a text box that stood
   open beside the chips, and the vetter let them through because its own
   instructions ended "...a plumber, learning the language, A JOB" - it
   was asking "is this a real need?", which a job certainly is, rather
   than "can Ally do this?", which it cannot.

   Run: node --test tests/unit/looking-for-scope.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOOKING_FOR_THEMES, questionByKey } from "../../src/frontend/lib/onboarding.ts";

const at = (...p: string[]) => join(import.meta.dirname, "..", "..", ...p);
const PAGE = readFileSync(at("src", "frontend", "app", "onboarding", "page.tsx"), "utf8");
const VETTER = readFileSync(at("src", "frontend", "lib", "prompts", "addition-vetter.v2.md"), "utf8");
const VET_ROUTE = readFileSync(at("src", "frontend", "app", "api", "vet", "route.ts"), "utf8");

describe("the chips promise only what Ally can do", () => {
  test("THE REPORTED CHIP IS GONE: nothing offers to set up a wifi connection", () => {
    for (const o of LOOKING_FOR_THEMES)
      assert.ok(!/wifi/i.test(o), `"${o}" promises something Ally does not do`);
    assert.ok(!LOOKING_FOR_THEMES.includes("Help me set up - house, wifi, the basics"));
  });

  test("the help line carries the examples the short chips cannot", () => {
    const help = questionByKey("looking_for")!.help!;
    for (const word of ["grocery", "chemist", "hospital", "school", "cafes", "malls", "parks"])
      assert.ok(help.includes(word), `the person should still see "${word}" somewhere`);
  });

  test("and it points at the Other chip, not at a text box", () => {
    const help = questionByKey("looking_for")!.help!;
    assert.match(help, /Tap Other/);
    assert.ok(!/type it below/i.test(help), "there is nothing below to type into any more");
  });
});

describe("Other is a chip, and saving runs the backend check", () => {
  test("there is no text box standing open beside the chips", () => {
    assert.ok(!/placeholder="Or type your own…"/.test(PAGE),
      "the box that invited \"help me sing a song\" before the chips were read");
  });

  test("the chip opens the panel, and the button says Save", () => {
    assert.match(PAGE, /className=\{otherOpen \? "chip chip-on" : "chip"\}/,
      "Other looks and behaves like the options beside it");
    assert.match(PAGE, /aria-expanded=\{otherOpen\}/, "and says so to a screen reader");
    assert.match(PAGE, /q\.allowCustom && otherOpen &&/, "the input exists only once Other is on");
    assert.match(PAGE, /\{adding \? "Checking…" : "Save"\}/);
  });

  test("a saved answer becomes a chip and the panel closes behind it", () => {
    assert.match(PAGE, /setMulti\(\[\.\.\.new Set\(\[\.\.\.multiNow, v\]\)\]\);\s*\n\s*setCustom\(""\);[\s\S]{0,180}?setOtherOpen\(false\);/);
  });

  test("SAVING STILL VALIDATES, in the browser and again on the server", () => {
    assert.match(PAGE, /const fixed = rules\.vetAddition\(v\);/, "the fixed rules, instantly");
    assert.match(PAGE, /fetch\("\/api\/vet"/, "then the judgement a word list cannot make");
    assert.match(VET_ROUTE, /const fixed = rules\.vetAddition\(text\);/,
      "a client check is a convenience, never a control");
  });
});

describe("the vetter asks whether ALLY can do it, not whether it is a real need", () => {
  test("THE ROOT CAUSE: a job is no longer on the yes list", () => {
    const instructions = VETTER.slice(VETTER.indexOf("## Instructions"), VETTER.indexOf("## Constraints"));
    assert.ok(!/learning the language, a job/i.test(instructions),
      "v1 ended its yes-list with 'a job', so 'Help me get a job' was allowed");
  });

  test("the whole of what Ally does is written down, and called the whole of it", () => {
    assert.match(VETTER, /## What Ally does, in full/);
    assert.match(VETTER, /This is the whole list\. There is nothing else\./);
    for (const capability of [/ANSWERS QUESTIONS ABOUT THE CITY/, /PUBLICLY AVAILABLE HOUSING LINKS/,
                              /CONNECTS PEOPLE WITH LOCALS/, /SAYS WHAT IS NEARBY/,
                              /HELPS BUILD A ROUTINE/])
      assert.match(VETTER, capability, `a capability the PM listed is missing: ${capability}`);
  });

  test("the line is drawn at Ally DOING it rather than saying where it is", () => {
    assert.match(VETTER, /It does not perform a service, teach\s+a skill, or secure an outcome/);
    assert.match(VETTER, /NO when what is asked for is ALLY DOING IT/);
  });

  test("both reported strings are examples now, with what Ally offers instead", () => {
    assert.match(VETTER, /Input: "help me get a job"\s*\nOutput: \{"settling_need":false/);
    assert.match(VETTER, /Input: "help me sing a song"\s*\nOutput: \{"settling_need":false/);
    /* A refusal names what Ally CAN do - never a bare no on the screen
       where Ally has just asked somebody what they need. */
    assert.match(VETTER, /can't find you work, but it can show you what's around/);
    assert.match(VETTER, /can't teach you to sing, though it can help you find a music class/);
  });

  test("but the PLACE behind the thing is still a yes - this is not a retreat", () => {
    assert.match(VETTER, /Input: "help me find a Kannada class nearby"\s*\nOutput: \{"settling_need":true/);
    assert.match(VETTER, /WHERE a singing class or a driving school\s*\n\s*is, it can do/);
    assert.match(VETTER, /"Chai" is a need\. "Gym" is a need\./);
    assert.match(VETTER, /YES when you are unsure/, "a wrong no is still the expensive one");
  });

  test("safety is untouched: it never depended on this call and still does not", () => {
    assert.match(VETTER, /You do NOT judge harm, dating, marriage or requests for someone's\s+personal details/);
    assert.match(VET_ROUTE, /RELEVANCE FAILS OPEN/,
      "an outage must not tell somebody their real need is not a need");
  });
});
