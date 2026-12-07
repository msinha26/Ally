import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* Screen wiring pins, the same technique as the clarify route pin: a page's
   source is read directly, because node --test cannot render a page, and
   the presence or absence of a button is the product decision, not a
   rendering accident.

   PM feedback 2026-12-07, verbatim: "there shouldn't be any Ask Local
   button in the satellite screen." The people screen (the matched locals
   on the map) IS the answer to an ask-locals, so the button said the same
   thing twice. This pin keeps it gone. */

const PAGE = resolve(
  import.meta.dirname, "..", "..",
  "src", "frontend", "app", "(app)", "requests", "[requestId]", "people", "page.tsx",
);

test("the satellite/people screen carries no Ask locals button (PM feedback 2026-12-07)", () => {
  const src = readFileSync(PAGE, "utf8");
  if (/AskLocals|Ask locals/.test(src))
    throw new Error("the people screen renders an Ask locals button again - the PM's rule is that it never does");
  if (!src.includes("there shouldn't be any Ask\n          Local button in the satellite screen"))
    throw new Error("the PM's rule is no longer quoted at the removal site - re-quote it if the screen is reworked");
});
