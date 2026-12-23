/* PM report 2026-12-20: "User likes a recommendation in curation, then
   dislikes another, then likes it again, then bookmarks a few times. The
   recommendation displayed VANISHES from the UI after a few rounds."
 
   The anti-vanish machinery was all in place and all of it ran. What it
   protected was the LIST; what the person looks at is the first four of it.
 
     - A like calls refreshForYou(), which drops both home-list requests, so
       the next render rebuilds Essentials and For You from a live fetch.
     - That fetch comes back with a different order or a different tail
       ("prominence varies call to call").
     - reviveIfEmpty() notices a card the rebuild dropped and restores it -
       by PUSHING IT ONTO THE END.
     - Home renders `basics.slice(0, 4)`.
 
   So a card sitting at position 3 was faithfully "saved" into position 6 and
   disappeared off the screen anyway. A card the rebuild merely REORDERED
   below fourth was not even noticed as missing, because it was still in the
   list. Every round of feedback pushed another one out.
 
   The rails therefore keep the order the person already saw: cards they
   have been shown stay where they were, and anything new comes after. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { CURATION_SIZE, mergeKeepingOrder } from "../../src/frontend/lib/home-rails.ts";

const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

type Card = { id: string };
const cards = (s: string): Card[] => [...s].map((id) => ({ id }));
const ids = (xs: Card[]) => xs.map((x) => x.id).join("");
const key = (x: Card) => x.id;
const all = () => true;
/* What Home actually shows of the Essentials rail. */
const shown = (xs: Card[]) => ids(xs.slice(0, 4));

describe("a card the person has seen keeps its place", () => {
  test("the reported bug: a dropped card comes back where it was, not last", () => {
    const good = cards("ABCDE");
    const rebuilt = cards("ABDEF");          // C dropped, F new
    const merged = mergeKeepingOrder(rebuilt, good, key, all);
    assert.equal(ids(merged), "ABCDEF", "C must return to third, not to the end");
    assert.equal(shown(merged), "ABCD", "and so must still be on the screen");
  });

  test("appending it instead is what made it vanish", () => {
    /* The old behaviour, written out, so the regression is unmistakable. */
    const good = cards("ABCDE");
    const rebuilt = cards("ABDEF");
    const appended = [...rebuilt, ...good.filter((g) => !rebuilt.some((r) => r.id === g.id))];
    assert.equal(shown(appended), "ABDE", "C was saved into position 6 and left the screen");
  });

  test("a rebuild that merely REORDERS cannot push one off the screen", () => {
    /* No card is missing here, so the old backfill did not even look. */
    const good = cards("ABCD");
    const rebuilt = cards("DCBA");
    assert.equal(shown(mergeKeepingOrder(rebuilt, good, key, all)), "ABCD");
  });

  test("several rounds of feedback are stable", () => {
    let good = cards("ABCDE");
    for (const rebuilt of [cards("ABDEF"), cards("BCEFG"), cards("FGA"), cards("CDEB")]) {
      const merged = mergeKeepingOrder(rebuilt, good, key, all);
      assert.equal(shown(merged), "ABCD", "the four on screen must not move");
      good = merged;
    }
  });
});

describe("new cards are kept, and hard filters still win", () => {
  test("anything genuinely new follows what was already there", () => {
    const merged = mergeKeepingOrder(cards("XY"), cards("AB"), key, all);
    assert.equal(ids(merged), "ABXY");
  });

  test("nothing shown before means the rebuild stands as built", () => {
    assert.equal(ids(mergeKeepingOrder(cards("CAB"), [], key, all)), "CAB");
  });

  test("a card that is no longer allowed is NOT revived", () => {
    /* Crossed out, an absolute no, or outside the attached area: those were
       removed by a hard filter and must stay removed. */
    const merged = mergeKeepingOrder(cards("ABD"), cards("ABCD"), key, (c) => c.id !== "C");
    assert.equal(ids(merged), "ABD", "C was filtered out on purpose");
  });

  test("a card still in the rebuild is never duplicated", () => {
    const merged = mergeKeepingOrder(cards("ABC"), cards("ABC"), key, all);
    assert.equal(ids(merged), "ABC");
  });
});

describe("the store uses it", () => {
  test("the backfill no longer pushes restored cards onto the end", () => {
    assert.match(STORE, /mergeKeepingOrder\(/, "reviveIfEmpty must merge, not append");
    assert.ok(!/\breq\.picks\.push\(g\);/.test(STORE),
      "the appending backfill is what put a restored card past the display cap");
  });
});

/* PM 2026-12-20: "the recommendation shown to the user by the AI model must
   be on the basis of API returned values AND the inputs given by the user
   during onboarding ... only relevant recommendation must be displayed."
 
   That is what the pipeline does: code fetches and filters by area, then AI
   call 5 (picks-writer.v3) is handed the candidates WITH their API values and
   the person's profile, and only its top CURATION_SIZE survive - the model
   selects, it does not merely order.
 
   The anti-vanish merge has to respect that. Re-adding every card a rebuild
   dropped grows the rail past the model's own cut, so cards it judged least
   relevant come back and accumulate with each round of feedback. The merge
   keeps the ORDER the person saw; it must not keep more than the curation
   was ever meant to show. */
describe("stability does not become an ever-growing rail", () => {
  test("the curation size is one shared number", () => {
    assert.equal(CURATION_SIZE, 5);
    /* PM 2026-12-21: the essentials rail curates a deeper POOL so "See all"
       has something to reveal, so the build's cut is now the size it was
       asked for - CURATION_SIZE for every rail but that one, which passes
       ESSENTIALS_POOL. The merge's cap is unchanged, and the anti-vanish
       merge still cannot grow a rail past the size it was built at. */
    assert.match(STORE, /let top = pool\.slice\(0, size\);/,
      "the build cuts at the size it was asked for");
    assert.match(STORE, /size: number = CURATION_SIZE/,
      "and that size defaults to the one shared number");
    assert.match(STORE, /await buildPicksAsync\(req, 11 \* 60, ESSENTIALS_POOL\)/,
      "only the essentials rail asks for the deeper pool");
  });

  test("a restored card replaces a new one rather than adding to it", () => {
    const good = cards("ABCDE");
    const rebuilt = cards("ABDEF");                 // C dropped, F new
    const merged = mergeKeepingOrder(rebuilt, good, key, all).slice(0, CURATION_SIZE);
    assert.equal(ids(merged), "ABCDE", "C comes back, F waits - the rail stays five");
  });

  test("round after round, the rail never grows", () => {
    let good = cards("ABCDE");
    for (const rebuilt of [cards("ABDEF"), cards("BCEFG"), cards("FGAHI"), cards("CDEBJ")]) {
      good = mergeKeepingOrder(rebuilt, good, key, all).slice(0, CURATION_SIZE);
      assert.equal(good.length, CURATION_SIZE, "five in, five out");
    }
    assert.equal(ids(good), "ABCDE");
  });

  test("a thin build still keeps what the person was shown", () => {
    const merged = mergeKeepingOrder(cards("A"), cards("ABCDE"), key, all).slice(0, CURATION_SIZE);
    assert.equal(ids(merged), "ABCDE", "a one-result rebuild must not empty the rail");
  });

  test("the store caps the merge", () => {
    assert.match(STORE, /\.slice\(0, Math\.max\(CURATION_SIZE, req\.picks\.length\)\)/,
      "the merged list must not grow past the curation size");
  });
});
