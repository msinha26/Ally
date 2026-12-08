/* The budget box on the ask screen accepts every whole rupee figure.
 *
 * PM 2026-12-08, verbatim: "The entered budget value is valid. The invalid
 * message must be prompted only if user enters alphabets. special
 * characters, decimal, negative numbers etc"
 *
 * The screenshot showed 89990 refused with the browser's native "Please
 * enter a valid value. The two nearest valid values are 89900 and 90000."
 * The cause was step={100} on the input: a step constraint makes every
 * non-multiple look invalid to the browser, and a person's real budget is
 * not a multiple of anything. With no step attribute, the browser's own
 * defaults enforce exactly the PM's rule: type="number" refuses alphabets
 * and special characters, the default step of 1 refuses decimals, min={0}
 * refuses negatives - and any whole rupee figure is valid.
 *
 * Run: node --test tests/unit/budget-input.test.ts
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ASK = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "ask", "page.tsx"),
  "utf8",
);

/* The budget input block, and only it: the field definition between the
   label and the help line under it, with the code comments stripped so a
   rule pinned in prose ("step={100} is gone") is never mistaken for the
   attribute itself. */
const BLOCK = /Budget for this one[\s\S]*?name="budgetRupees"[\s\S]*?defaultValue=\{[^}]*\}\s*\/>/.exec(ASK)?.[0] ?? "";
const BUDGET = BLOCK.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the budget box refuses only what it must (PM 2026-12-08)", () => {
  test("there is no step constraint: 89990 is a valid budget, not a near-miss", () => {
    assert.ok(BUDGET.length > 0, "the budget input is still on the ask screen");
    assert.ok(!/step=/.test(BUDGET),
      "step={100} is what made the browser call 89990 invalid with 'nearest valid values'");
  });

  test("alphabets and special characters are still refused: the box stays a number", () => {
    assert.match(BUDGET, /type="number"/);
    assert.match(BUDGET, /inputMode="numeric"/);
  });

  test("negative numbers are still refused", () => {
    assert.match(BUDGET, /min=\{0\}/);
  });

  test("decimals are still refused by the browser's own default step of 1", () => {
    /* No step attribute means step=1 by the HTML spec's default, so a
       decimal trips stepMismatch exactly like a multiple-of-100 rule
       did - only now against the right granularity, whole rupees. */
    assert.ok(!/step=/.test(BUDGET));
  });

  test("the PM instruction is quoted where the fix lives", () => {
    assert.match(ASK, /The entered budget value is\s+valid\. The invalid message must be prompted only if user\s+enters alphabets/);
  });
});
