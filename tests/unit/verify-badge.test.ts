/* The verification icons (PM rule 2026-12-09, verbatim: "Verified profile
   icon - blue, unverified profile icon- gray. Place the icons next to the
   user's name" - the typo and spacing in the quote kept as she wrote it).

   Pinned here so none of it can drift:
   1. The two states are the two icons she screenshotted: a BLUE rosette
      seal with a white check for verified, a GRAY rosette seal with a
      gray question mark for not verified. Never green, never amber, and
      never a different shape per state: same rosette, different colour
      and mark.
   2. The icon is DRAWN (an SVG path), never a typed character or an
      emoji, so it renders the same everywhere.
   3. The words still travel with the colour: aria-label and title carry
      Verified / Not verified yet for hover and screen readers.
   4. The badge sits NEXT TO THE USER'S NAME on every surface that shows
      a person: the profile header (it used to sit in the line under the
      name), the chat row (it used to appear only inside the expanded
      panel), the chat header, the chats list, the helper trust card, the
      radius finder and the report's About line. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../src/frontend");
const BADGE = readFileSync(join(SRC, "components/VerifyBadge.tsx"), "utf8");

describe("the two icons: blue check for verified, gray question mark for not (PM 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim at the badge", () => {
    assert.match(BADGE, /Verified profile icon - blue, unverified\s+profile icon- gray\. Place\s+the icons next to\s+the user's name/);
  });

  test("verified is a blue rosette with a white check, never green", () => {
    assert.ok(BADGE.includes("#2563eb"), "the verified blue is gone");
    assert.ok(!BADGE.includes("#17603f"), "the old green is back");
    assert.match(BADGE, /d=\{SEAL\} fill=\{VERIFIED_BLUE\}/);
    assert.match(BADGE, /stroke="#fff" strokeWidth="2\.1"/);
  });

  test("not verified is a gray rosette with a gray question mark", () => {
    assert.ok(BADGE.includes("#c9cfd9"), "the gray seal fill is gone");
    assert.ok(BADGE.includes("#5f6877"), "the gray mark colour is gone");
    assert.match(BADGE, /<circle cx="10\.1" cy="14\.6" r="1\.1" fill=\{MARK_GRAY\} \/>/, "the question mark's dot is gone");
  });

  test("the mark is drawn, never typed or an emoji", () => {
    assert.doesNotMatch(BADGE, />\?</, "a typed question mark crept in");
    assert.ok(BADGE.includes("sealPath"), "the rosette is no longer drawn");
  });

  test("the words travel with the colour", () => {
    assert.match(BADGE, /aria-label="Verified"/);
    assert.match(BADGE, /aria-label="Not verified yet"/);
    assert.match(BADGE, /<title>Verified<\/title>/);
    assert.match(BADGE, /<title>Not verified yet<\/title>/);
  });
});

describe("the icons sit next to the user's name on every surface", () => {
  test("the profile header: the badge is beside the name itself", () => {
    const page = readFileSync(join(SRC, "app/(app)/profile/page.tsx"), "utf8");
    /* The badge moved OUT of the meta line under the name and INTO the
       flex row that carries the h1 name. */
    const header = page.slice(page.indexOf("{m.displayName}"), page.indexOf("{m.basics.areaName}"));
    assert.ok(header.includes("VerifyBadge"), "the badge is not in the name's row any more");
  });

  test("the chat row: the badge rides beside the name, closed state included", () => {
    const row = readFileSync(join(SRC, "app/(app)/chats/ChatRow.tsx"), "utf8");
    const nameRow = row.slice(row.indexOf("{name}"), row.indexOf("s.label"));
    assert.ok(nameRow.includes("VerifyBadge"), "the badge is not beside the name on the closed row");
  });

  test("the other name surfaces keep the badge beside the name", () => {
    const sites = [
      ["app/(app)/chats/[threadId]/page.tsx", "{person.displayName}"],
      ["app/(app)/chats/QuestionsList.tsx", "g.person!.displayName"],
      ["components/Trust.tsx", "{person.displayName}"],
      ["app/(app)/requests/[requestId]/people/RadiusFinder.tsx", "{c.person.displayName}"],
      ["app/(app)/me/reports/page.tsx", "{subjectPerson.displayName}"],
    ] as const;
    for (const [file, name] of sites) {
      const src = readFileSync(join(SRC, file), "utf8");
      const at = src.indexOf(name);
      assert.ok(at >= 0, `${file}: the name anchor is gone; update this pin`);
      const after = src.slice(at, at + 400);
      assert.ok(after.includes("VerifyBadge"), `${file}: the badge is not near the name`);
    }
  });
});
