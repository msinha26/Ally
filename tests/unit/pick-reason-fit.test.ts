/* PM report 2026-12-20, three real cards from the source popup:
 
     a fairground   ->  "You moved with a pet."
     a sweets shop  ->  "You said you meditate."
     a McDonald's   ->  "You sketch and paint."
 
   Every one was TRUE of the person and had nothing to do with the place.
   They were also, word for word, the examples picks-writer.v3 listed:
 
     - **About THIS person.** Ground it in something they told Ally ...
       "you sketch and paint", "you moved with a pet", "you said you
       meditate".
     Good: `you said you meditate`, `you moved with a pet`, ...
 
   So the model was not reasoning at all - it was handing out the three
   phrases the prompt had given it. A bare phrase with no place attached
   is copyable, and it got copied. Worse than "only a partial match": it
   states a false reason for the choice, and the person can see it is
   false.
 
   v4 makes the reason the FIT - true of the person AND of this
   candidate - and every example is now a PAIR, so there is no fragment
   to lift. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { PICKS_WRITER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend", "lib");
const PROMPT = readFileSync(join(root, "prompts", PICKS_WRITER_PROMPT), "utf8");
const STORE = readFileSync(join(root, "store.ts"), "utf8");

describe("the reason must fit the place, not just the person", () => {
  test("the prompt says so in those terms", () => {
    assert.match(PROMPT, /The reason is the FIT, not a fact about the person/);
    assert.match(PROMPT, /true of BOTH SIDES AT ONCE/);
    assert.match(PROMPT, /NEVER A PERSONAL FACT THE PLACE DOES NOT SUPPORT/);
  });

  test("the three reported cards are named as the failure they were", () => {
    for (const bad of ["You moved with a pet", "You said you meditate", "You sketch and paint"]) {
      assert.ok(new RegExp(bad, "i").test(PROMPT), `${bad} must be shown as the error`);
    }
    assert.match(PROMPT, /a fairground\s+->\s+"You moved with a pet\."/);
  });

  test("and the fallback when nothing connects is what the place is FOR", () => {
    assert.match(PROMPT, /say what\s+the place is FOR instead/i);
    assert.match(PROMPT, /worth knowing before an emergency/);
  });
});

describe("no example can be copied as a whole reason", () => {
  test("every example is a PAIR - a candidate and its reason", () => {
    assert.match(PROMPT, /Examples, as PAIRS - a reason is never meaningful on its own/);
    /* Each good example names the candidate it was read off. */
    for (const pair of [/p1 \(vet, 24 hours\)\s+->/, /p3 \(eatery, south indian\)\s+->/]) {
      assert.match(PROMPT, pair);
    }
  });

  test("the bare 'Good:' list that was being copied is gone", () => {
    assert.ok(!/^Good: `/m.test(PROMPT),
      "a list of loose phrases is a menu, and it was used as one");
  });

  test("and two picks may not share a reason", () => {
    assert.match(PROMPT, /Never the same reason twice/);
  });
});

describe("the model's own sentence is fact-checked before it is shown", () => {
  test("it goes through rejectModelFacts, like everything else on the card", () => {
    /* `reason` was guarded and is code-written anyway; this is the one
       line on a pick the model actually writes, and it was displayed
       unchecked. */
    assert.match(STORE, /function modelWhy\(said: string \| undefined\): string \| null/);
    assert.match(STORE, /try \{ rejectModelFacts\(text\); \} catch \{ return null; \}/);
    /* The branch is in the essentials test below; here it is enough that
       the model's sentence never reaches a card unchecked. */
    assert.match(STORE, /modelWhy\(ranked\.why\.get\(k\.result\.id\)\)/);
  });

  test("a rejected sentence falls back to the fixed line, never to nothing", () => {
    assert.match(STORE, /\?\? k\.whyAsked/,
      "rules.whyRecommended answers when the model's does not pass");
  });

  test("the no-numbers rule is still stated to the model too", () => {
    assert.match(PROMPT, /\*\*NO NUMBERS\.\*\*/);
    assert.match(PROMPT, /A reason carrying a digit is dropped/);
  });
});

describe("an essential's reason is the NEED, never a preference (PM 2026-12-20)", () => {
  /* "For essentials such as hospitals, pharmacy, schools, grocery store,
     bus stand, metro station etc.. we can provide generic reasons as they
     satisfy basic human need. User does not need to explicitly state that
     he likes hospitals." And: "essentials could be stationary shops too,
     Bank ATM, park too, etc."

     There is no judgement to make about a hospital - the need IS the
     reason - so the model has nothing to add and every chance to invent a
     preference nobody stated, which is how a fairground came to be
     recommended "because you moved with a pet". A property of the
     CATEGORY, so it is decided in code. */
  const RULES = readFileSync(join(root, "rules.ts"), "utf8");

  test("an essential takes the fixed line first; everything else takes the model's", () => {
    assert.match(STORE, /k\.matched\.some\(\(c\) => rules\.ESSENTIAL_CATEGORIES\.includes\(c\)\)/);
    assert.match(STORE, /\? \(k\.whyAsked \?\? modelWhy\(ranked\.why\.get\(k\.result\.id\)\)\)/);
    assert.match(STORE, /: \(modelWhy\(ranked\.why\.get\(k\.result\.id\)\) \?\? k\.whyAsked\)/);
  });

  test("the matched categories reach the pick, or the test above is unreachable", () => {
    assert.match(STORE, /whyAsked, matched \}/);
  });

  test("every kind the PM named is an essential", () => {
    for (const k of ["hospital", "pharmacy", "school", "grocery", "park",
                     "transport", "bank", "store"]) {
      assert.match(RULES, new RegExp(`"${k}"`), `${k} must be in ESSENTIAL_CATEGORIES`);
    }
  });

  test("and each has a need-shaped line, with no preference in it", () => {
    const table = /const WHY_ESSENTIAL: Record<string, string> = \{[\s\S]*?\n\};/.exec(RULES)?.[0] ?? "";
    assert.ok(table, "WHY_ESSENTIAL must be findable");
    for (const k of ["hospital", "pharmacy", "school", "grocery", "park",
                     "transport", "bank", "store"]) {
      assert.match(table, new RegExp(`${k}:`), `${k} needs its own line`);
    }
    assert.ok(!/you (like|said|love|enjoy)/i.test(table),
      "an essential's reason never claims a preference");
  });

  test("a bus stand and a metro station are reachable at all", () => {
    const PLACES = readFileSync(join(root, "integrations", "places.ts"), "utf8");
    assert.match(PLACES, /transport: \["transit_station", "bus_station", "train_station", "subway_station"\]/);
    assert.match(PLACES, /bank: \["bank", "atm"\]/);
  });
});

describe("preferences OR need, and never a contradiction (PM 2026-12-20)", () => {
  /* "The reason ... is either based on user's preferences or otherwise
     having logical reasoning which DOES NOT CONTRADICT what user said. If
     user said nothing about it e.g. user said nothing pertaining to gym,
     but Ally recommended gym -> a logical reason could be that health is
     essential." */

  test("both kinds of reason are named as good", () => {
    assert.match(PROMPT, /Two kinds of reason, and both are good/);
    assert.match(PROMPT, /FROM WHAT THEY TOLD ALLY/);
    assert.match(PROMPT, /THE NEED IT ANSWERS/);
    assert.match(PROMPT, /not a lesser answer and not an apology/);
  });

  test("silence is not a preference - the gym case the PM gave", () => {
    assert.match(PROMPT, /SILENCE IS NOT A PREFERENCE/);
    assert.match(PROMPT, /staying active\s+is a basic need/);
    assert.match(PROMPT, /"you love the gym" is a lie/);
  });

  test("a reason may never contradict what they said", () => {
    assert.match(PROMPT, /Never contradict what they told you/i);
    assert.match(PROMPT, /vegetarian\s+->\s+never a reason about loving meat/);
    assert.match(PROMPT, /dislike spicy\s+->\s+never "the spice you like"/);
    assert.match(PROMPT, /do not drink\s+->\s+never "your kind of bar"/);
  });

  test("an absolute no is never dressed up as something they wanted", () => {
    assert.match(PROMPT, /absolute-no list/);
    assert.match(PROMPT, /do not write a reason that pretends they wanted it/);
  });

  test("the honest way out is stated, so there is always one", () => {
    assert.match(PROMPT, /do not\s+reach for a reason that smooths it over/i);
    assert.match(PROMPT, /is always\s+available, and is never a contradiction/);
  });

  test("the contradictions appear among the bad examples too", () => {
    assert.match(PROMPT, /`the meat you love`\s+\(contradicts them\)/);
    assert.match(PROMPT, /`you love the gym`\s+\(they never said it\)/);
  });
});

describe("PM 2026-12-23: the source popup is never truncated off-screen", () => {
  test("its max height is the real space on its opening side, not a fixed cap", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "components", "Trust.tsx"), "utf8");
    assert.ok(!/maxHeight:\s*"70vh"/.test(src), "a fixed 70vh cap can still overflow the viewport edge");
    assert.match(src, /const spaceAbove = r\.top - 8;/);
    assert.match(src, /const spaceBelow = window\.innerHeight - r\.bottom - 8;/);
    assert.match(src, /const up = spaceAbove >= spaceBelow;/, "the side with MORE room wins - a near-top card must not open upward into less space than 160px");
    assert.ok(!/spaceAbove >= 220 \|\|/.test(src), "the old OR-clause opened upward with a fixed 160px floor and cut the popup top off");
    assert.match(src, /setMaxH\(Math\.max\(80, Math\.min\(side, window\.innerHeight - 16\)\)\)/, "maxH never exceeds the opening side's real space");
    assert.match(src, /maxHeight: maxH, overflowY: "auto"/);
  });
});

describe("PM 2026-12-24: the Source popup is never clipped by the rail's overflow", () => {
  test("the popup renders through a portal with position:fixed, so .hm-rail's overflow-y:hidden cannot cut it", () => {
    const src = readFileSync(join(root, "..", "components", "Trust.tsx"), "utf8");
    assert.match(src, /import \{ createPortal \} from "react-dom"/);
    assert.match(src, /open && geo && createPortal\(/);
    assert.match(src, /position: "fixed", zIndex: 60, left: geo\.left/);
    assert.match(src, /document\.body,\s*\n\s*\)\}/, "portal target is document.body");
    assert.ok(!/position: "absolute", zIndex: 5, left: 0/.test(src), "no absolutely-positioned popup inside the card remains");
  });

  test("the popup closes on scroll/resize and taps inside the portal do not close it", () => {
    const src = readFileSync(join(root, "..", "components", "Trust.tsx"), "utf8");
    assert.match(src, /window\.addEventListener\("scroll", onMove, true\)/);
    assert.match(src, /window\.addEventListener\("resize", onMove\)/);
    assert.match(src, /popupRef\.current\?\.contains\(t\)/);
  });

  test("the horizontal rail still clips only its own scroll, the popup is outside it", () => {
    const css = readFileSync(join(root, "..", "app", "globals.css"), "utf8");
    assert.match(css, /\.hm-rail \{\s*\n\s*display: flex; gap: 12px; overflow-x: auto; overflow-y: hidden;/,
      "the rail keeps its horizontal scroll (unchanged); the popup no longer lives inside it");
  });
});
