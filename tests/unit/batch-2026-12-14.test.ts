/* PM batch 2026-12-14. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(F, p), "utf8");
const PAGE = read("app/onboarding/page.tsx");
const RHYTHM = read("app/(app)/rhythm/page.tsx");
const ASK = read("app/(app)/ask/page.tsx");

describe("a skip is only honoured when the answer is actually there", () => {
  test("THE REPORT: seven questions were never asked, and the profile said so", () => {
    /* The review named them as already answered and pinned none of them;
       the loop honoured every name it was given. */
    assert.match(PAGE, /function applySkips\(/, "one shared rule");
    assert.ok(PAGE.includes('if (value !== undefined && String(value).trim() !== "") into[k] = true;'),
      "a skip without a value is not a skip");
  });

  test("it is checked against what THIS reading pinned, so a real skip still works", () => {
    assert.ok(PAGE.includes("applySkips(r.skip, nextSkipped, nextAnswers)"),
      "nextAnswers already holds the values just extracted");
  });

  test("both paths use it - the answer AND the follow-up reply", () => {
    assert.equal((PAGE.match(/applySkips\(r\.skip/g) ?? []).length, 2,
      "a rule enforced in one of two places is a rule with a way around it");
  });

  test("an ignored skip is logged, so this is visible next time", () => {
    assert.ok(PAGE.includes("skip IGNORED for"));
  });
});

describe("a city whose areas have not loaded", () => {
  test("the ask form says so and will not send", () => {
    /* PM 2026-12-24: the select moved into AreaMultiSelect, which carries
       the "No areas loaded yet" option; the ask page still passes the
       empty snapshot and the disabled flag. */
    const MULTI = read("components/AreaMultiSelect.tsx");
    assert.ok(MULTI.includes("No areas loaded yet"));
    assert.ok(ASK.includes("disabled={areas.areasSnapshot().length === 0}"));
    assert.match(ASK, /couldn&apos;t load this city&apos;s areas/);
  });

  test("'Not sure yet' is never the only thing on offer", () => {
    /* ORDER CHANGED 2026-12-14, PM: "Keep not decided yet as the 1st
       value in the multiselect dropdown to be shown to the user." What
       this pin defends is unchanged and is not the order: with no areas
       loaded there is nothing to be unsure BETWEEN, so the list is
       empty rather than that one option on its own. */
    assert.ok(PAGE.includes('? ((runtimeAreas ?? []).length > 0 ? ["Not sure yet", ...runtimeAreas!] : [])'),
      "with nothing loaded there is nothing to be unsure between");
  });

  test("and the empty list says which city it could not find areas for", () => {
    assert.match(PAGE, /No areas found for \{answers\.city \?\? "this city"\} yet/);
  });
});

describe("the guided screen's own text", () => {
  test("the bar measures what the caption measures", () => {
    assert.ok(PAGE.includes("? Math.round((guidedAnswered / starters.length) * 100)"),
      "seventeen of seventeen answered must not leave the bar a quarter full");
  });

  test("nothing invites a press of a disabled button, and no redundant count line above the mic (PM 2026-12-18: the milestone bar already shows the count)", () => {
    assert.ok(!/keep going, or press Next whenever/.test(PAGE));
    assert.ok(!/of \$\{starters\.length\} answered/.test(PAGE), "the N-of-M count line is removed");
    assert.match(PAGE, /Math\.round\(\(guidedAnswered \/ starters\.length\) \* 100\)/, "the milestone bar still shows the count");
  });

  test("completeness is read from the stored answer, not the cleared draft", () => {
    /* The splitting moved into onboarding.guidedAnsweredCount on
       2026-12-21 - it has to count a SPOKEN answer, which lands on a row
       of its own - but what it is READ FROM is the point of this pin and
       is unchanged: the draft while editing, the stored answer after. */
    assert.ok(PAGE.includes('guidedAnsweredCount(draft || answers[q.key] || "")'),
      "coming back to a finished answer must not disable Next");
  });

  test("an unchanged answer is not sent to the review again", () => {
    assert.ok(PAGE.includes("const unchanged = stored !== null && answers[q.key] === stored;"),
      "Back then Next must land on the same summary, not a fresh follow-up");
  });
});

describe("rhythm & bookmarks (separate tabs since 2026-12-16)", () => {
  const BMARKS = read("app/(app)/bookmarks/page.tsx");
  const BMLIST = read("app/(app)/bookmarks/BookmarksList.tsx");
  test("the rhythm screen names the city the week belongs to", () => {
    assert.match(RHYTHM, /cityById\(currentUser\(\)\.cityId/, "live cities included");
    assert.match(RHYTHM, /pill pill-neutral/);
  });

  test("an empty set of bookmarks says so on the BOOKMARKS tab, like an empty week does", () => {
    assert.ok(BMARKS.includes("No bookmarks yet"));
    assert.ok(BMARKS.includes("saved.length === 0"));
    assert.ok(!RHYTHM.includes("No bookmarks yet"), "rhythm tab no longer carries the bookmark section");
  });

  test("a bookmark can be removed from the bookmarks tab via the icon toggle", () => {
    assert.ok(BMLIST.includes('name="action" value="unsave"'));
    assert.ok(BMLIST.includes('title="Save"'), "hover reads Save (PM 2026-12-18)");
    assert.ok(!BMLIST.includes("hidePlaceAction"), "removing a bookmark is not crossing out");
  });
});
