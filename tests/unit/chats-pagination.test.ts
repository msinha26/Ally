/* PM 2026-12-16: "Your Questions MUST ALSO HAVE PAGINATION." Updated
   2026-12-22: pagination after 10 per CATEGORY TAB (All / Answered by
   Ally / Community), per the My Queries redesign.

   Run: node --test tests/unit/chats-pagination.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CHATS_DIR = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats");
const PAGE = readFileSync(join(CHATS_DIR, "page.tsx"), "utf8");
const LIST = readFileSync(join(CHATS_DIR, "QuestionsList.tsx"), "utf8");
const CSS = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "globals.css"), "utf8");

describe("My Queries paginates at 10 per category tab", () => {
  test("the page size is 10 and the FILTERED list slices by pages", () => {
    assert.match(LIST, /export const QUESTIONS_PAGE = 10;/);
    assert.match(LIST, /filtered\.slice\(\(current - 1\) \* QUESTIONS_PAGE, current \* QUESTIONS_PAGE\)/);
    assert.match(LIST, /const totalPages = Math\.max\(1, Math\.ceil\(filtered\.length \/ QUESTIONS_PAGE\)\)/);
    /* PM 2026-12-16: a real pager - previous, numbered pages, next - so the
       person navigates left and right across pages. */
    assert.match(LIST, /aria-label="Previous page"/);
    assert.match(LIST, /aria-label="Next page"/);
    assert.match(LIST, /aria-label=\{`Page \$\{n\}`\}/);
    assert.match(LIST, /aria-current=\{n === current \? "page" : undefined\}/);
    assert.ok(!/Show more/.test(LIST), "the forward-only Show more is gone");
  });

  test("category tabs: All / Answered by Ally / Community, reference look, no search box", () => {
    assert.match(LIST, /role="tablist"/);
    assert.match(LIST, /className="qtabs"/);
    assert.match(LIST, /\{ key: "all", label: "All", count: questions\.length \}/);
    assert.match(LIST, /\{ key: "ally", label: "Answered by Ally", count: allyCount \}/);
    assert.match(LIST, /\{ key: "community", label: "Community", count: communityCount \}/);
    assert.match(LIST, /aria-selected=\{tab === t\.key\}/);
    /* PM 2026-12-22, the reference: the selected tab is a light-gray pill
       (.qtab.is-active) and unselected tabs carry NO fill; no count is
       rendered on a tab - the posted / responses line below carries the
       numbers. */
    assert.match(LIST, /className=\{tab === t\.key \? "qtab is-active" : "qtab"\}/);
    assert.ok(!/>\s*\{t\.label\}\s*<span/.test(LIST), "no count span inside the tab button");
    assert.match(LIST, /\{postedCount\} posted · \{responsesCount\}/);
    assert.ok(!/Search queries/.test(LIST), "no search feature, per the standing instruction");
    assert.match(LIST, /useEffect\(\(\) => \{ setPage\(1\); \}, \[tab\]\)/, "switching tab restarts at page 1");
  });

  test("the tab bar styles match the reference: hairline divider, gray active pill", () => {
    assert.match(CSS, /\.qtabs \{[^}]*border-bottom: 1px solid var\(--border\)/);
    assert.match(CSS, /\.qtab \{[^}]*background: transparent[^}]*color: var\(--ink-muted\)/);
    assert.match(CSS, /\.qtab\.is-active \{ background: var\(--neutral-bg\); color: var\(--ink\); font-weight: 600; \}/);
  });

  test("the page renders the paginated list, not the raw map", () => {
    assert.match(PAGE, /<QuestionsList questions=\{questions\} \/>/);
    assert.ok(!/questions\.map\(\(q\) =>/.test(PAGE.replace(/\/\*[\s\S]*?\*\//g, "")),
      "the unpaginated map is gone from the page");
  });
});

describe("the dates sit in the title row, right-aligned (PM 2026-12-16)", () => {
  test("one row carries the question and the posted/updated dates", () => {
    assert.match(LIST, /<div className="row" style=\{\{ alignItems: "baseline", gap: 10, flexWrap: "wrap" \}\}>/);
    assert.match(LIST, /flex: 1 \}\}>{q\.questionText}</);
    assert.match(LIST, /whiteSpace: "nowrap" \}\}>\s*Posted \{stamp\(q\.postedAt\)\}/,
      "the posted date follows the title in the same row");
    assert.match(LIST, /Posted to \{q\.postedTo\}\s*\{q\.updatedAt/,
      "Posted-to and the updated status share the row below the title");
  });
});

describe("the header matches the reference: count badge + arrow CTA", () => {
  test("the title carries a count badge; the CTA is the words alone", () => {
    assert.match(PAGE, /Queries/);
    assert.match(PAGE, /aria-label=\{\`\$\{questions\.length\} queries\`\}/);
    assert.match(PAGE, /Find Company/);
    /* PM 2026-12-27: "remove the arrow from Find Company button" - the
       words are the button. The '+' went earlier the same day for the
       same reason. */
    assert.ok(!/Find Company →/.test(PAGE), "no arrow on the Find Company button");
    assert.ok(!/\+ Find Company/.test(PAGE), "PM 2026-12-27: no '+' sign on the Find Company button");
  });

  test("the empty state shows when NO query exists in any category", () => {
    assert.match(PAGE, /questions\.length === 0 \? \(/);
    assert.match(PAGE, /You haven&#x27;t asked anything yet|You haven't asked anything yet/);
  });

  test("PM 2026-12-24: exactly one Find Company button, and on the empty screen it sits BELOW the empty container", () => {
    /* The CTA text appears twice in source but in mutually exclusive
       branches: header only when the list is non-empty... */
    assert.match(PAGE, /\{questions\.length > 0 && \(\s*<Link href="\/chats\/new"/);
    /* ...and on the empty branch the CTA comes after the <Empty .../> block
       (comments stripped first, so a comment mentioning the CTA cannot
       confuse the order check). */
    const code = PAGE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
    const emptyBranch = code.slice(code.indexOf("questions.length === 0 ? ("));
    const emptyAt = emptyBranch.indexOf("<Empty");
    const ctaAt = emptyBranch.indexOf("Find Company");
    assert.ok(emptyAt !== -1 && ctaAt !== -1 && ctaAt > emptyAt,
      "the CTA renders after the empty-state container");
  });
});

describe("the posted/response counts follow the selected tab and count actual responses", () => {
  test("ally tab counts chatbot queries + Ally answers; community counts local queries + local replies; all sums both", () => {
    assert.match(LIST, /q\.chatbotMessages\.filter\(\(m\) => m\.role === "ally"\)\.length/,
      "Ally responses = Ally's actual answers in the chatbot sessions");
    assert.match(LIST, /q\.replyCount/, "local responses = actual reply messages from locals");
    assert.match(LIST, /tab === "ally" \? allyResponses/);
    assert.match(LIST, /tab === "community" \? communityResponses/);
    assert.match(LIST, /: allyResponses \+ communityResponses/);
    assert.match(LIST, /\{postedCount\} posted · \{responsesCount\}/);
  });

  test("the header no longer shows a global posted/replies line", () => {
    assert.ok(!/with replies/.test(PAGE), "the server-side answered count is gone from the header");
  });
});
