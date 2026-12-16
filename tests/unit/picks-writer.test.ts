/* AI call 5, the Picks writer (HLD section 8), ranking half.

   PM 2026-12-10, verbatim: "Ensure that the recommendation that we are
   providing to the user in the curation list depends upon the area that he
   has selected as well as the personality of the user, the preferences of
   the user ... it will then read the profile information or the past
   feedback of the user, which he liked, and then it will suggest, and then
   it will kind of sort and decide which recommendations to show the user."

   These pins hold the LINE the ranking may not cross, which matters more
   than the ordering itself: the model may reorder what code fetched and
   filtered, and it may do nothing else. It cannot invent a place, lose
   one, put back something a hard filter removed, or emit a single fact. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyOrder } from "../../src/frontend/lib/picksWriter.ts";
import { PICKS_WRITER_PROMPT, composeSystemPrompt, PROMPT_PARTS } from "../../src/frontend/lib/prompts/compose.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const PROMPT = readFileSync(join(F, "lib/prompts", PICKS_WRITER_PROMPT), "utf8");
const STORE = readFileSync(join(F, "lib/store.ts"), "utf8");
const WRITER = readFileSync(join(F, "lib/picksWriter.ts"), "utf8");

describe("the ranking can reorder the candidates and do nothing else", () => {
  const ids = ["a", "b", "c"];

  test("a good reply is used as given", () => {
    assert.deepEqual(applyOrder(ids, { order: ["c", "a", "b"] }), ["c", "a", "b"]);
  });

  test("an id that was never a candidate cannot appear", () => {
    assert.deepEqual(applyOrder(ids, { order: ["zzz", "c", "a", "b"] }), ["c", "a", "b"]);
  });

  test("a candidate the model forgot is never lost", () => {
    assert.deepEqual(applyOrder(ids, { order: ["c"] }), ["c", "a", "b"],
      "the rest keep the order code already put them in");
  });

  test("a repeated id is counted once", () => {
    assert.deepEqual(applyOrder(ids, { order: ["b", "b", "b"] }), ["b", "a", "c"]);
  });

  test("junk, empty and missing replies all leave the order alone", () => {
    for (const reply of [{}, { order: [] }, { order: "nope" }, null, undefined, 42, { order: [1, 2] }])
      assert.deepEqual(applyOrder(ids, reply), ids, `failed on ${JSON.stringify(reply)}`);
  });

  test("the set of ids out is always the set of ids in", () => {
    const out = applyOrder(ids, { order: ["zzz", "b", "b"] });
    assert.deepEqual([...out].sort(), [...ids].sort(), "never invents, never loses");
  });
});

describe("the line the prompt may not cross", () => {
  test("it is a complete prompt, with every PRD 12.3 part", () => {
    for (const part of PROMPT_PARTS)
      assert.ok(composeSystemPrompt(PICKS_WRITER_PROMPT, [join(F, "lib/prompts")]).includes(`## ${part}`),
        `missing part: ${part}`);
  });

  test("it quotes the PM instruction that asked for it", () => {
    assert.ok(PROMPT.includes("depends upon the area that he has selected"));
  });

  test("it forbids emitting any fact, and any paid placement", () => {
    assert.match(PROMPT, /Never output a number/);
    assert.match(PROMPT, /paid placement/);
  });

  test("it is told the person's own ask outranks anything inferred", () => {
    assert.match(PROMPT, /outranks anything inferred/);
  });

  test("the protected attributes are named as out of bounds", () => {
    assert.match(PROMPT, /Gender and age are\s+not given to you/);
  });
});

describe("where it sits, and what happens when it cannot run", () => {
  test("the app server starts it at a fixed step inside buildPicksAsync", () => {
    const build = STORE.slice(STORE.indexOf("async function buildPicksAsync"));
    assert.ok(build.indexOf("rankPicks(") > 0, "the call is made from the pick builder");
    assert.ok(build.indexOf("stripAbsoluteNos") < build.indexOf("rankPicks("),
      "the hard filters run BEFORE it, so it can never put back what they removed");
    /* Against the real construction site, not a mention in a comment. */
    assert.ok(build.indexOf("rankPicks(") < build.indexOf("const picks: Pick[]"),
      "the ranking happens before the picks are built, and the facts are substituted after");
  });

  test("the hard-filter list is never sent to the model", () => {
    assert.ok(!/absoluteNos|absolute_nos/.test(WRITER),
      "fixed rules live in code and never travel to a prompt (constitution 6)");
  });

  test("with no key it returns the order it was given, which is the old behaviour", () => {
    assert.match(WRITER, /const apiKey = process\.env\.MISTRAL_API_KEY\?\.trim\(\) \|\| "";/);
    assert.match(WRITER, /if \(!apiKey \|\| candidates\.length < 2\) return \{ order: ids, why: new Map\(\) \};/);
    assert.match(WRITER, /max_tokens: Math\.min\(8192, 512 \+ candidates\.length \* 160\)/, "the reply budget must scale with the candidate list - 800 truncated the JSON mid-string");
  });

  test("a failure falls back rather than dropping the list", () => {
    const tail = WRITER.slice(WRITER.indexOf("export async function rankPicks"));
    assert.match(tail, /catch/, "a throw must not reach the caller");
    /* CHANGED 2026-12-14: rankPicks returns the order AND the model's
       own reason per pick ("AI model needs to provide reasoning because
       AI model decides on recommendation"), so the fallback hands back
       the full list with no reasons rather than a bare array. */
    assert.match(tail, /return \{ order: ids, why: new Map\(\) \};[\s\S]*\}/,
      "the fallback returns the full list");
  });
});

/* PM 2026-12-13: "ensure that the curation recommendation is done by AI
   after reading user's profile and API values returned."

   v1 showed the model only the kind of place and how it was described.
   It could not tell a 400 m walk from a 3 km one, a well-reviewed place
   from an unrated one, or a cheap cup from an expensive one - so it was
   ranking on taste alone while code did the rest. It now sees what the
   places API returned, and more of the profile, and the line it may not
   cross is unchanged: weigh the figures, never repeat them. */
describe("the ranker reads the profile AND the API values", () => {
  const WRITER = readFileSync(join(F, "lib/picksWriter.ts"), "utf8");
  /* Comments are stripped before the never-see checks: this module
     DOCUMENTS why gender, age and the absolute-no list are excluded, and
     the words in that explanation must not read as the thing itself. */
  const CODE = WRITER.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const STORE2 = readFileSync(join(F, "lib/store.ts"), "utf8");
  const V2 = readFileSync(join(F, "lib/prompts", PICKS_WRITER_PROMPT), "utf8").replace(/\s+/g, " ");

  test("the candidate carries what the payload returned", () => {
    for (const field of ["distanceM", "rating", "reviewCount", "priceMinor"])
      assert.ok(new RegExp(`${field}:`).test(WRITER), `a candidate must carry ${field}`);
  });

  test("the person carries the rest of the profile that bears on a place", () => {
    for (const field of ["vegetarian", "drinks", "budgetMinor", "movedWith", "stayLength"])
      assert.ok(new RegExp(`${field}:`).test(WRITER), `the profile must include ${field}`);
  });

  test("the pick builder passes both, from the same payload it substitutes from", () => {
    const build = STORE2.slice(STORE2.indexOf("async function buildPicksAsync"));
    assert.ok(build.includes("distanceM: k.distanceM"), "the distance it already measured");
    assert.ok(build.includes("rating: k.result.rating"), "the rating the API returned");
    assert.ok(build.includes("vegetarian: p.food?.vegetarian"), "and the profile");
  });

  test("the three things it must never see, stay unseen", () => {
    assert.ok(!/absoluteNos|absolute_nos/.test(CODE),
      "a hard filter handed to a ranker becomes a preference (R-13)");
    assert.ok(!/\bgender\b|\bageBand\b/.test(CODE),
      "no suggestion may ever turn on gender or age (constitution 3)");
    assert.ok(!/summaryPrivate/.test(CODE),
      "the private summary is the whole profile in prose, and carries both in");
  });

  test("the prompt says weigh them, never repeat them", () => {
    assert.ok(V2.includes("WEIGH THE FIGURES, NEVER REPEAT THEM"));
    /* CHANGED 2026-12-14: the reply holds ids AND a short reason for
       each, because the model decides the order and so says why. The
       rule this pins is the one that matters and is unchanged - no
       FIGURE appears in either. */
    assert.ok(V2.includes("your reply holds ids and the short reason for each"));
    assert.ok(V2.includes("NO FIGURE appears in either"));
    assert.ok(V2.includes('after reading user\'s profile and API values returned'),
      "the PM instruction is quoted at the changed site");
  });

  test("the reply schema admits ids and a reason, and no figure", () => {
    /* CHANGED 2026-12-14: the model decides the order, so it says why
       ("AI model needs to provide reasoning because AI model decides on
       recommendation"). What this pins is unchanged and is the point of
       it: there is no field a NUMBER can arrive in, and a reason that
       carries a digit is dropped by reasonsFrom rather than repaired. */
    const schema = WRITER.slice(WRITER.indexOf("function orderSchema"), WRITER.indexOf("async function callMistral"));
    assert.ok(schema.includes('required: ["order", "why"]'));
    /* FIELD NAMES, not prose: the `because` description names the very
       figures it forbids, which is the point of it. */
    const fields = [...schema.matchAll(/^\s{8,}([a-z_]+): \{/gm)].map((m) => m[1]);
    for (const f of fields)
      assert.ok(!/rating|distance|price|duration|count/.test(f),
        `a field a number can arrive in: ${f}`);
    /* The two the model actually fills, and nothing shaped like a
       figure. (The rest - items, properties - are JSON Schema's own.) */
    assert.ok(fields.includes("order") && fields.includes("why"));
    assert.ok(fields.includes("because") && fields.includes("id"));
    assert.match(WRITER, /if \(\/\\d\/\.test\(text\)\) continue;/,
      "a reason with a digit in it never reaches the card");
  });
});
