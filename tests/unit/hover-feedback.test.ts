/* PM rule 2026-12-10, verbatim: "ENURE THAT USER CAN LIKE OR DISLIKE
   CURATED RECOMMENDATION AND CHAT WITH LOCALS ONLY WHEN HE HOVERS OVER THE
   RECOMMENDATION OR CHAT AND THEN THE LIKE AND DISLIKE OPTION AS PRESENT IN
   SCREENSHOT APPEARS. ONCE LIKES OR DISLIKED, THE LIKE DISLIKE STAYS THERE.
   LIKE / DISLIKE SHOULD NOT APPEAR OF USER DOES NOT HOVER OVER THE
   RECOMMENDATION OR INDIVIDUAL CHATS" */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordFeedback, isDisliked, addSlot, rhythm, resetStore, db } from "../../src/frontend/lib/store.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const TRUST = readFileSync(join(F, "components/Trust.tsx"), "utf8");
const CSS = readFileSync(join(F, "app/globals.css"), "utf8");
const HOME = readFileSync(join(F, "app/(app)/home/page.tsx"), "utf8");

describe("like and dislike appear on hover, and stay once given", () => {
  test("a recommendation offers BOTH, not just like", () => {
    assert.ok(TRUST.includes("export function FeedbackButtons"));
    assert.ok(TRUST.includes('name="action" value="not_for_me"'), "dislike is a real action");
    assert.ok(/Not for me/.test(TRUST));
  });

  test("the pair is hidden until the card is hovered", () => {
    assert.match(CSS, /\.hover-reveal:not\(\.is-answered\) \{ opacity: 0; \}/);
    assert.match(CSS, /\.hover-host:hover \.hover-reveal/);
    assert.ok(TRUST.includes('className={`hover-reveal${answered ? " is-answered" : ""}`}'));
  });

  test("pressed: only the thumb glyph is coloured, never the circle around it", () => {
    /* PM 2026-12-16: "Only the area within the thumbs up and down must be
       colored. NOT THE CIRCLE OUTSIDE IT." The pressed button keeps a
       transparent background; the colour lands on the SVG fill only. */
    assert.match(TRUST, /background: "transparent",/,
      "the button background never fills");
    assert.ok(!/background: isUp \?/.test(TRUST) && !/background: isDown \?/.test(TRUST),
      "no pressed state fills the button");
    assert.match(TRUST, /fill=\{isUp \? "currentColor" : "none"\}/, "the like glyph fills when pressed");
    assert.match(TRUST, /fill=\{isDown \? "currentColor" : "none"\}/, "the dislike glyph fills when pressed");
    assert.match(TRUST, /color: isUp \? "var\(--lantern-ink\)" : "var\(--ink-muted\)"/);
    assert.match(TRUST, /color: isDown \? "var\(--danger\)" : "var\(--ink-muted\)"/);
  });

  test("the card itself is the hover host", () => {
    assert.ok(/hover-host/.test(TRUST), "the whole card reveals, not just a corner of it");
  });

  test("ONCE LIKED OR DISLIKED IT STAYS - is-answered opts out of hiding", () => {
    assert.ok(TRUST.includes("const answered = pressed !== null;"));
    assert.match(CSS, /:not\(\.is-answered\)/,
      "an answered card is never hidden again, hover or no hover");
  });

  test("it is reachable without a mouse, which hover alone would prevent", () => {
    assert.match(CSS, /focus-within/, "tabbing to it must reveal it");
    assert.match(CSS, /@media \(hover: hover\) and \(pointer: fine\)/,
      "a touch screen cannot hover, so there the controls are simply always shown");
  });

  test("the home list passes the dislike state through", () => {
    assert.ok(HOME.includes("disliked={isDisliked(pk.id)}"));
    assert.ok(HOME.includes("isDisliked"), "imported from the store");
  });
});

describe("the backend captures WHEN each of these happened (PM 2026-12-10)", () => {
  test("both are stamped when they happen", () => {
    resetStore();
    recordFeedback("pk-1", "like", null);
    recordFeedback("pk-2", "not_for_me", "too loud");
    const [dislike, like] = db().feedback;
    for (const f of [like, dislike]) {
      assert.ok(f.at, `${f.action} must carry its time`);
      assert.ok(!Number.isNaN(Date.parse(f.at)), `${f.action} time must be a real instant`);
    }
  });

  test("a dislike is readable back, so a card can stay answered across a reload", () => {
    resetStore();
    recordFeedback("pk-2", "not_for_me", null);
    assert.equal(isDisliked("pk-2"), true);
    assert.equal(isDisliked("pk-9"), false);
  });
});

/* PM rule 2026-12-10, verbatim: "CAPTURE CAPTURE DATE TIME OF LIKE /
   DISLIKE IN BACKEND. CAPTURE DATE TIME OF ADD TO RYTHM IN BACKEND."

   Timestamps, not auto-created entries: nothing lands in a person's week
   because they liked a place. Adding to the rhythm stays the deliberate
   act it already is, and what is recorded is WHEN they did it. */
describe("adding to the rhythm is stamped too", () => {
  test("a slot carries the instant it was added", () => {
    resetStore();
    const s = addSlot({
      placeId: "pl-1", title: "Third Wave Coffee",
      weekday: 2, startTime: "08:00", endTime: "09:00",
    });
    assert.ok(s.createdAt, "a slot without its time cannot say how long it has stood");
    assert.ok(!Number.isNaN(Date.parse(s.createdAt)), "a real instant");
  });

  test("the time survives being read back", () => {
    resetStore();
    const s = addSlot({
      placeId: null, title: "Sunday market",
      weekday: 0, startTime: "10:00", endTime: "11:00",
    });
    assert.equal(rhythm()[0]?.createdAt, s.createdAt);
  });

  test("a like does NOT put anything in the rhythm by itself", () => {
    resetStore();
    recordFeedback("pk-1", "like", null);
    assert.equal(rhythm().length, 0,
      "liking a place is not agreeing to do it every week");
  });
});
