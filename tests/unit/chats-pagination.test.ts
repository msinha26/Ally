/* PM 2026-12-16: "Your Questions MUST ALSO HAVE PAGINATION. AT MAX 6
   QUESTIONS/CHATS CAN BE SHOWN BEFORE PAGINATION."

   Run: node --test tests/unit/chats-pagination.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CHATS_DIR = join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "chats");
const PAGE = readFileSync(join(CHATS_DIR, "page.tsx"), "utf8");
const LIST = readFileSync(join(CHATS_DIR, "QuestionsList.tsx"), "utf8");

describe("Your Questions paginates at max 6 per page", () => {
  test("the page size is 6 and the list slices by pages", () => {
    assert.match(LIST, /export const QUESTIONS_PAGE = 6;/);
    assert.match(LIST, /questions\.slice\(0, pages \* QUESTIONS_PAGE\)/);
    assert.match(LIST, /Show more \(\{remaining\} more\)/,
      "the next page is one tap away, with the remaining count");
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
