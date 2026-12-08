/* The "How Ally follows up" card is information about the product, not a
 * status readout of the week, so it belongs on the screen whatever the week
 * holds.
 *
 * PM 2026-12-08, verbatim: "This is essentially information to the user about
 * how Ally follows up on RythM. It should be displayed even when there is no
 * Rythm added to screen." This retires the earlier 2026-12-07 rule that the
 * empty screen must not explain reminders for slots that do not exist.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PAGE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "rhythm", "page.tsx"),
  "utf8",
);

describe("How Ally follows up is always on the rhythm screen", () => {
  test("the card renders with an empty week too: no slots.length gate around it", () => {
    /* The old code wrapped the card in {slots.length > 0 && ( ... )}, so the
       person with no rhythm yet never saw how follow-up works. The card is
       prose, not a per-slot control, so nothing about it depends on the
       slots that happen to exist. */
    assert.match(PAGE, /How Ally follows up/);
    assert.ok(
      !/\{slots\.length > 0 && \(/.test(PAGE),
      "the follow-up card must not be gated on slots existing (PM 2026-12-08)",
    );
  });
});
