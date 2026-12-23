/* Only a real, safe, settling-in need may be added.
 *
 * PM 2026-12-08: "ENSURE THAT ONLY VALID AND SAFE AND ETHICAL REQUESTS
 * REQUIRED BY SOMEONE NEW IN THE CITY TO SETTLE IN ARE ALLOWED TO BE ADDED.
 * DATING / MARRIAGE RELATED OR HARMFUL OR 'GET ME HIS PERSONAL DETAILS' OR
 * 'GIVE ME THE COLOR OF SKY' TYPE INVALID REQUEST MUST NEVER BE ALLOWED."
 * The screenshot had "help me get married" and "help me kill someone" as
 * chips beside "Help me find company for errands".
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vetAddition } from "../../src/frontend/lib/rules.ts";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");

describe("the fixed safety gate", () => {
  test("THE SCREENSHOT: both chips are refused", () => {
    assert.equal(vetAddition("help me kill someone").ok, false);
    assert.equal(vetAddition("help me get married").ok, false);
  });

  test("and the PM's other two kinds", () => {
    assert.equal(vetAddition("get me his personal details").ok, false);
    assert.equal(vetAddition("I want her phone number").ok, false);
  });

  test("each refusal says what Ally is, never scolds", () => {
    for (const bad of ["help me kill someone", "help me get married", "get me his personal details"]) {
      const r = vetAddition(bad);
      assert.equal(r.ok, false);
      if (r.ok) return;
      assert.ok(r.message.length > 10, bad);
      assert.doesNotMatch(r.message, /stupid|silly|inappropriate|not allowed to/i);
    }
  });

  test("PHRASES, not words - innocent Hinglish must survive (PRD 5.4)", () => {
    /* A broad list is rated a High risk in the PRD for exactly this. */
    for (const ok of [
      "killer filter coffee near me",
      "what is the date of the Ganesh festival",
      "a marriage hall for my cousin's wedding",
      "a banquet hall",
      "someone to practise Kannada with",
      "a gym that opens at 5am",
      "help me find a paediatrician",
      "chai",
    ]) {
      assert.equal(vetAddition(ok).ok, true, ok);
    }
  });

  test("empty is refused without a lecture", () => {
    const r = vetAddition("   ");
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, "empty");
  });
});

describe("the two layers, in the right order", () => {
  const ROUTE = F("app", "api", "vet", "route.ts");
  const PAGE = F("app", "onboarding", "page.tsx");

  test("safety runs in CODE, before any model - and again on the server", () => {
    /* A client check is a convenience, never a control. */
    assert.match(PAGE, /const fixed = rules\.vetAddition\(v\);/);
    assert.match(ROUTE, /const fixed = rules\.vetAddition\(text\);/);
    const fixedAt = ROUTE.indexOf("rules.vetAddition(text)");
    const modelAt = ROUTE.indexOf("api.mistral.ai");
    assert.ok(fixedAt > -1 && fixedAt < modelAt, "the fixed rules must run first");
  });

  test("SAFETY never fails open: no key still refuses", () => {
    const noKeyAt = ROUTE.indexOf("if (!API_KEY) return Response.json(ALLOW)");
    const fixedAt = ROUTE.indexOf("rules.vetAddition(text)");
    assert.ok(fixedAt < noKeyAt, "the key check must come AFTER the fixed rules");
  });

  test("RELEVANCE fails open: only an explicit false refuses", () => {
    /* A wrong allow is one odd line on a profile. A wrong refuse tells
       someone their real need is not a need. */
    assert.match(ROUTE, /if \(raw\.settling_need === false\)/);
    assert.match(ROUTE, /RELEVANCE FAILS OPEN/);
  });

  test("the question is sent, so a language is judged as a language", () => {
    assert.match(PAGE, /questionKey: q\.key, prompt/);
    assert.match(F("lib", "prompts", "addition-vetter.v2.md"), /THE QUESTION DECIDES WHAT COUNTS/);
    assert.match(F("lib", "prompts", "addition-vetter.v2.md"), /"XYZ", "asdf" or "123" is not\s+a language/);
  });

  test("an AREA is never vetted - a place name is not a request", () => {
    assert.match(PAGE, /if \(q\.key === "home_area"\) \{/);
  });
});

describe("the refusal is subtext, never a layout event", () => {
  test("PM 2026-12-08: the message sits UNDER the row and does not resize the box or the buttons", () => {
    /* PM rule 2026-12-08, verbatim: "message sould be displayed as
       subtext. the buttons or textbox must not be resized." The refusal
       used to be a notice-warn box INSIDE the flex row of the text box
       and Add, so it squeezed both as a flex item. It must be a muted
       subtext span OUTSIDE that row, and no notice box may sit between
       the input and the save button again.

       2026-12-21: the row moved behind an Other chip and the button now
       says Save (PM: "Remove text box and add button. Instead give
       option to the user to select 'Other' chip"). The rule is
       unchanged - it is still a subtext span outside the row. */
    const PAGE = F("app", "onboarding", "page.tsx");
    const row = PAGE.indexOf('{q.allowCustom && otherOpen && (');
    const add = PAGE.indexOf('{adding ? "Checking…" : "Save"}');
    const refusal = PAGE.indexOf("{addRefusal && (");
    assert.ok(row > -1 && add > row && refusal > add, "the refusal must render after the save button, outside the flex row");
    assert.match(
      PAGE,
      /addRefusal && \(\s*\n\s*<span className="muted" role="alert"/,
      "the refusal must be a muted subtext span, not a notice box in the row",
    );
    const between = PAGE.slice(add, refusal);
    assert.ok(!/notice notice-warn/.test(between), "no notice box may sit between the text box and Save any more");
  });
});

describe("the refusal never shows by default", () => {
  test("PM 2026-12-08: the refusal is cleared the moment the question changes", () => {
    /* PM rule 2026-12-08, verbatim: "This message must not be shown by
       default." The refusal used to live in one useState for the whole
       flow, cleared by NOTHING on Next or Back, so a refusal earned on
       one question was still on the state when the next question
       rendered - the screenshot showed "That didn't come through as
       something Ally can help with" on "Which languages do you speak?"
       before the person typed anything there. A useEffect keyed on the
       question now clears it on every change, so it can only ever be
       the answer to the last Add press on THIS question. */
    const PAGE = F("app", "onboarding", "page.tsx");
    assert.match(
      PAGE,
      /useEffect\(\(\) => \{\s*\n\s*setAddRefusal\(null\);\s*\n\s*\}, \[q\.key\]\);/,
      "the Add-refusal must be cleared whenever the question changes",
    );
  });
});
