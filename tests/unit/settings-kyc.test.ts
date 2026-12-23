/* The settings screen: WhatsApp connect removed, KYC renamed.
 *
 * PM 2026-12-08, verbatim: "Remove connect with Whatapp from the UI in
 * setting screen. Only gmail and calendar connect will be shown. keep the
 * bakend Whatsapp integration code intact. Rename verification to KYC"
 *
 * Two independent rules in one instruction, and both directions matter:
 * the UI offers exactly two connections (Gmail and Google Calendar) and
 * never shows a WhatsApp connect row; the backend integration code for
 * WhatsApp stays whole, because nothing of it was deleted.
 *
 * Run: node --test tests/unit/settings-kyc.test.ts
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...parts: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", ...parts), "utf8");

const CONNECTIONS = F("src", "frontend", "components", "Connections.tsx");
const SETTINGS = F("src", "frontend", "app", "(app)", "settings", "page.tsx");
const PROFILE = F("src", "frontend", "app", "(app)", "profile", "page.tsx");
const STORE = F("src", "frontend", "lib", "store.ts");

describe("the connections section offers exactly two connects (PM 2026-12-08)", () => {
  test("Gmail and Google Calendar rows are shown", () => {
    assert.match(CONNECTIONS, /keyName="email"/);
    assert.match(CONNECTIONS, /keyName="googleCalendar"/);
  });

  test("no WhatsApp row is rendered - the settings screen never offers it", () => {
    assert.ok(!/keyName="whatsapp"/.test(CONNECTIONS),
      "the PM's instruction was to remove the WhatsApp connect from this UI");
  });

  test("no UI copy leans on WhatsApp any more: the email line and the footer stand alone", () => {
    assert.ok(!/fallback when WhatsApp/.test(CONNECTIONS));
    assert.ok(!/Your number and your email address/.test(CONNECTIONS));
  });

  test("the PENDING pill is removed from the connections header (PM 2026-12-17)", () => {
    assert.ok(!/pending=\{/.test(SETTINGS), "no pending prop passed to ConnectionsSection");
    assert.ok(!/alerts\.whatsapp/.test(SETTINGS));
  });
});

describe("the WhatsApp integration code is INTACT behind the UI (PM 2026-12-08: \"keep the bakend Whatsapp integration code intact\")", () => {
  test("the store still knows the WhatsApp channel and its grant", () => {
    assert.match(STORE, /"whatsapp"/);
    assert.match(STORE, /whatsapp: \{ connected: false/);
  });

  test("the backend grant itself is still pinned whole, in its own file", () => {
    const CONNECTIONS_TESTS = F("tests", "integration", "connections.test.ts");
    assert.match(CONNECTIONS_TESTS, /connectChannel\("whatsapp"/);
  });
});

describe("verification is renamed to KYC (PM 2026-12-08)", () => {
  test("the settings section is headed KYC, not Verification", () => {
    assert.match(SETTINGS, />KYC</);
    assert.ok(!/>Verification</.test(SETTINGS));
  });

  test("the PM instruction is quoted where the rename lives", () => {
    assert.match(SETTINGS, /Rename verification to KYC/);
  });

  test("the Profile's pointer to the controls says KYC too", () => {
    assert.match(PROFILE, /KYC, how Ally reaches you/);
    assert.ok(!/Verification, how Ally reaches you/.test(PROFILE));
  });

  test("the rename is words only: the flow it opens is unchanged", () => {
    assert.match(SETTINGS, /href="\/verify"/);
  });
});

test("the Google Calendar 'Pending' pill uses the same warn color as KYC's (PM 2026-12-17)", () => {
  const c = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/components/Connections.tsx"), "utf8");
  /* PM 2026-12-21: both cards moved to the .st- scope, where the warn
     colour is .st-pill-amber. The thing pinned is unchanged: ONE colour
     for the Pending state, shared by the calendar row and KYC. */
  assert.match(c, /connected \? "st-pill st-pill-green" : "st-pill st-pill-amber"/);
  const settings = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/settings/page.tsx"), "utf8");
  assert.match(settings, /: "Pending"\}/);
  assert.ok(settings.includes('"st-pill st-pill-amber"'), "KYC Pending is the same amber");
});

test("the Settings header no longer says 'Who you are is on Profile...' (PM 2026-12-17)", () => {
  const settings = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/settings/page.tsx"), "utf8");
  assert.ok(!settings.includes("Who you are is on Profile"), "the line is removed");
});

test("Reports does not show 'Not arrived yet' (PM 2026-12-17)", () => {
  const r = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/reports/page.tsx"), "utf8");
  assert.ok(!r.includes('"Not arrived yet"'), "the fallback text is gone from Reports");
});

test("Bookmarks header does not say 'Nothing bookmarked yet' under the city (PM 2026-12-17)", () => {
  const b = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/bookmarks/page.tsx"), "utf8");
  assert.ok(!b.includes("Nothing bookmarked yet"), "the duplicate empty-state line is gone");
  assert.ok(b.includes("No bookmarks yet"), "the explanatory card remains");
});
