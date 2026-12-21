/* The 17 guided sentences are typed into `draft`, a plain useState string
   that was persisted NOWHERE. Everything else about the flow survived a
   remount - answers, skips, which question - so a reload landed the person
   back on Tell Me About Yourself with an empty box and nine sentences of
   their own words gone. (Found alongside the PM report of 2026-12-20; the
   blank question 1 was a different fault in the same machinery.)

   The box now travels with the rest of the draft. Two things make that
   safe, and both are pinned here:

     - the text belongs to ONE question, so it is restored only onto the
       question it was typed into; and
     - `revealed` travels with it. Without it the screen restores nine
       sentences and then decides all seventeen are present, which makes
       every starter a required prefix and the whole box read-only. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  isEmptyDraft, mayHydrate, readDraft, worthSaving, writeDraft,
} from "../../src/frontend/lib/onboardingDraft.ts";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const PAGE = readFileSync(join(root, "app", "onboarding", "page.tsx"), "utf8");
const ROUTE = readFileSync(join(root, "app", "api", "onboarding", "draft", "route.ts"), "utf8");

/* A sessionStorage good enough to round-trip through. */
function withStorage(run: () => void) {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try { run(); } finally { delete (globalThis as Record<string, unknown>).window; }
}
afterEach(() => { delete (globalThis as Record<string, unknown>).window; });

const NINE = [
  "1. I moved or will move to Prayagraj because ...work",
  "",
  "9. On weekends I like to ...walk by the river",
].join("\n");

describe("the box in progress is part of the draft", () => {
  test("it survives a round trip, with the question it belongs to", () => {
    withStorage(() => {
      writeDraft({ answers: { name: "Meha" }, skipped: {}, i: 5,
                   text: NINE, textFor: "about_you", revealed: 9 });
      const back = readDraft();
      assert.equal(back.text, NINE, "nine sentences of their own words");
      assert.equal(back.textFor, "about_you", "and which question they belong to");
      assert.equal(back.revealed, 9, "and how many starters had been typed");
      assert.equal(back.i, 5);
    });
  });

  test("a draft written by the older build still reads", () => {
    withStorage(() => {
      (globalThis as { window: { sessionStorage: Storage } }).window.sessionStorage
        .setItem("ally.onboarding.draft.v1",
          JSON.stringify({ answers: { name: "Meha" }, skipped: {}, i: 5 }));
      const back = readDraft();
      assert.equal(back.text, "", "no text, but no crash and no undefined");
      assert.equal(back.textFor, "");
      assert.equal(back.revealed, 0);
      assert.equal(back.i, 5, "what it did hold is kept");
    });
  });
});

describe("someone mid-sentence is never treated as having nothing", () => {
  test("text alone makes a draft worth keeping", () => {
    const typing = { answers: {}, skipped: {}, i: 0, text: NINE, textFor: "about_you", revealed: 9 };
    assert.equal(isEmptyDraft(typing), false, "they are nine sentences in");
    assert.equal(worthSaving(typing), true);
  });

  test("and worth protecting from a late server response", () => {
    const typing = { answers: {}, skipped: {}, i: 0, text: NINE, textFor: "about_you", revealed: 9 };
    assert.equal(mayHydrate({ answers: { name: "Meha" }, skipped: {}, i: 3 }, typing), false,
      "a resume must never overwrite a box being typed into");
  });

  test("whitespace alone is still nothing", () => {
    assert.equal(isEmptyDraft({ answers: {}, skipped: {}, i: 0, text: "   \n  " }), true);
  });
});

describe("the screen restores it onto the right question only", () => {
  test("the box and the starter count are both seeded from the draft", () => {
    assert.match(PAGE, /useState\(boot\.text/, "the box starts from the stored text");
    assert.match(PAGE, /useState\(boot\.revealed/, "and the starter count travels with it");
  });

  test("the reset effect does not wipe the sentence count it just restored", () => {
    /* `setRevealed(0)` fires on every q.key change, mount included. Letting
       it run on the restored question would drop the count to zero, and the
       screen would then decide all seventeen starters were present and
       refuse every edit. */
    const effect = /useEffect\(\(\) => \{\s*guidedRun\.current \+= 1;[\s\S]*?\}, \[q\.key\]\);/.exec(PAGE)?.[0] ?? "";
    assert.ok(effect, "the reset effect must be findable");
    assert.match(effect, /resumedFor\.current/, "it must know when a question was just resumed");
    assert.ok(effect.indexOf("return;") < effect.indexOf("setRevealed(0)"),
      "the resumed question returns before the count is reset");
  });

  test("text typed into another question is not pasted into this one", () => {
    const effect = /useEffect\(\(\) => \{\s*guidedRun\.current \+= 1;[\s\S]*?\}, \[q\.key\]\);/.exec(PAGE)?.[0] ?? "";
    assert.match(effect, /setDraft\(""\)/, "a draft belonging elsewhere must be cleared");
  });
});

describe("the text does not cost a request per keystroke", () => {
  test("the server copy of the in-progress box is debounced", () => {
    assert.match(PAGE, /SERVER_TEXT_SAVE_MS/, "a keystroke must not POST");
    assert.match(PAGE, /clearTimeout/, "and the pending save must be cancellable");
  });

  test("a committed answer still goes up immediately", () => {
    assert.match(PAGE, /\}, \[answers, skipped, i\]\);/,
      "answers, skips and position keep their own un-debounced save");
  });
});

describe("the route carries the text too", () => {
  test("it accepts, bounds and stores it", () => {
    assert.match(ROUTE, /d\.text/, "the route must accept the in-progress box");
    assert.match(ROUTE, /slice\(0, /, "and cap it, since it is free text from a client");
    assert.match(ROUTE, /revealed/, "and the starter count with it");
  });
});
