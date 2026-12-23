/* The guided box is TWO layers: a textarea whose text is transparent, and a
   backdrop behind it that paints the same string with Ally's sentence
   starters emphasised. The caret you see is the textarea's; the glyphs you
   see are the backdrop's. They are only ever the same box because they
   measure the same.

   Until 2026-12-20 they did not. The backdrop drew each starter in <strong>,
   and Inter's bold glyphs are WIDER than its regular ones, while the
   textarea underneath held those same characters at weight 400. So:
   
     - the caret sat a few pixels left of the words on every starter line,
       and clicking at a spot selected a different character than the one
       under the finger; and
     - a line long enough to wrap broke at a DIFFERENT word in each layer,
       which puts every following line a whole line out of register - the
       common case on a phone, with seventeen long sentences.
   
   The emphasis is therefore drawn without touching metrics. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PAGE = readFileSync(join(root, "app", "onboarding", "page.tsx"), "utf8");
const CSS = readFileSync(join(root, "app", "globals.css"), "utf8");

describe("the backdrop and the textarea measure identically", () => {
  test("both layers take their text metrics from ONE object", () => {
    assert.match(PAGE, /const GUIDED_TEXT/,
      "the shared metrics must exist in one place, not be retyped per layer");
    const uses = PAGE.match(/\.\.\.GUIDED_TEXT/g) ?? [];
    assert.equal(uses.length, 2, "exactly the backdrop and the guided textarea spread it");
  });

  test("the metrics that drive wrapping are all pinned", () => {
    const m = /const GUIDED_TEXT[^=]*= \{([\s\S]*?)\n  \};/.exec(PAGE)?.[1] ?? "";
    assert.ok(m, "GUIDED_TEXT must be findable");
    for (const prop of ["fontFamily", "fontSize", "fontWeight", "lineHeight",
                        "letterSpacing", "whiteSpace", "overflowWrap", "wordBreak"]) {
      assert.ok(m.includes(prop), `${prop} must be shared, or the layers can wrap differently`);
    }
    assert.match(m, /fontWeight: 400/, "the shared weight is the textarea's own");
    assert.match(m, /lineHeight: 2\.1/, "PM 2026-12-18: a readable gap between sentences");
  });

  test("a scrollbar cannot narrow one layer and not the other", () => {
    /* The textarea scrolls past 420px and the backdrop does not. Without a
       reserved gutter in both, the scrollbar appearing re-wraps one layer. */
    assert.match(PAGE, /scrollbarGutter: "stable"/,
      "both layers must reserve the scrollbar gutter");
  });

  test("the person cannot drag the box out of register", () => {
    assert.match(PAGE, /resize: "none"/,
      "the height is JS-managed; a manual resize only desyncs the layers");
  });

  test("the emphasis adds no advance width", () => {
    /* Scoped to the painter - <strong> is right elsewhere on the page, it is
       only inside this backdrop that weight breaks the layer alignment. */
    const painter = /const boldStarters[\s\S]*?\n  \};/.exec(PAGE)?.[0] ?? "";
    assert.ok(painter, "boldStarters must be findable");
    assert.ok(!/<strong>/.test(painter),
      "a bold starter is wider than the textarea's regular text under it");
    assert.match(painter, /className="starter-ink"/, "the starter gets a metric-neutral class");
    const rule = /\.starter-ink \{([\s\S]*?)\}/.exec(CSS)?.[1] ?? "";
    assert.ok(rule, ".starter-ink must be defined");
    assert.match(rule, /font-weight: 400/, "the emphasis must not change the weight");
    assert.match(rule, /text-stroke/, "it is thickened with a stroke, which takes no width");
  });

  test("a trailing newline still gets a line box in the backdrop", () => {
    /* pre-wrap can collapse the empty last line that the textarea does
       render, which shifts the two layers apart by one line. */
    assert.match(PAGE, /\\u200b/, "the backdrop must force its final line box");
  });

  test("the padding and border still match the textarea's", () => {
    assert.match(CSS, /\.input, \.textarea, \.select \{[\s\S]*?padding: 11px 14px;/);
    assert.match(PAGE, /padding: "11px 14px", border: "1px solid transparent"/,
      "the backdrop's box must match .textarea's padding and border width");
  });
});
