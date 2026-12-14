import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/* PM 2026-12-08, verbatim: "remove ask locals from this position. It is
   too below in the screen. Add it at an optimal place so that it is
   visible and user is informed that he can ask locals if he has questions
   on the items / places recommended."

   These pins hold the new position: the Home Ask locals CTA sits at the
   top of the Curated for you section, directly under the heading, so it
   is visible before the first recommended pick - not below both panes. */

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const homePage = readFileSync(
  join(FRONTEND, "app", "(app)", "home", "page.tsx"),
  "utf8",
);

test("the Home Ask locals CTA appears exactly once", () => {
  const count = (homePage.match(/<AskLocalsCta/g) ?? []).length;
  if (count !== 1)
    throw new Error(
      `expected exactly one AskLocalsCta on Home (item 32: one per screen), found ${count}`,
    );
});

test("the Home Ask locals CTA sits above the Essentials pane, not below both panes", () => {
  const cta = homePage.indexOf("<AskLocalsCta");
  const essentials = homePage.indexOf("pane 1: essentials");
  const basedOnPane = homePage.indexOf("pane 2: the personalised half");
  if (cta === -1 || essentials === -1 || basedOnPane === -1)
    throw new Error("home page structure changed: could not locate the CTA or the panes");
  if (!(cta < essentials && cta < basedOnPane))
    throw new Error(
      "the Ask locals CTA is not at the top of the curated section - PM 2026-12-08: it must be visible, above the recommended items, not below them",
    );
});

test("the CTA still carries the recommended-items question and the consent note", () => {
  if (!homePage.includes("I have questions about what Ally suggested near here"))
    throw new Error("the question sent to locals was reworded away from the recommended items");
  if (
    !homePage.includes(
      "People who live near ${areaName} see your question. Nobody is contacted until you tap.",
    )
  )
    throw new Error("the who-gets-asked consent note was dropped from the Home CTA");
});

test("the empty rails still offer Ask locals instead, and the CTA still stands down when they do", () => {
  /* THREE rails since 2026-12-14, not two: the PM named Essentials,
     "You might like to explore these" and Events. Each keeps its own
     empty-state offer, and the CTA still stands down when they are all
     empty so the offer is never stacked on top of them. */
  const empties = (homePage.match(/label: "Ask locals instead"/g) ?? []).length;
  if (empties !== 3)
    throw new Error(
      `expected the three curated rails to keep their empty-state offers, found ${empties}`,
    );
  if (!homePage.includes("(basics.length > 0 || picks.length > 0 || events.length > 0) && ("))
    throw new Error("the CTA condition was removed: it must not stack on the empty-state offers");
});

test("the PM instruction is quoted verbatim at the changed site", () => {
  /* The quote is wrapped across comment lines, so pin the unbroken
     fragment of the verbatim instruction. */
  if (!homePage.includes("It is too below in the screen"))
    throw new Error("the verbatim PM instruction comment is missing at the moved CTA");
});
