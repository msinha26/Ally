/* PM 2026-12-24: "Make the EDIT and SAVE buttons on the profile, setting,
   plan and rhythm screens slightly thinner vertically and black in color
   like the KYC button. DO NOT CHANGE THE HORIZONTAL WIDTH OF THE SAVE AND
   EDIT BUTTONS." The KYC button is .st-btn.st-btn-dark (dark --st-ink,
   white text). One shared class, .btn-slim-dark, carries the dark color and
   the KYC button's 44px height; it is added alongside the existing button class
   so width (full-width .st-btn, minWidth/flex inline styles) is untouched. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");

const CSS = read("app/globals.css");
const PROFILE = read("app/(app)/profile/page.tsx");
const PROFILE_EDIT = read("app/(app)/profile/edit/page.tsx");
const PROFILE_EDIT_LIKES = read("app/(app)/profile/edit/likes/page.tsx");
const CONTROLS = read("app/(app)/me/Controls.tsx");
const PLAN_ROW = read("app/(app)/plan/PlanStepRow.tsx");
const SLOT_CARD = read("app/(app)/rhythm/SlotCard.tsx");
const ADD_SLOT = read("app/(app)/rhythm/AddSlot.tsx");

describe(".btn-slim-dark is the dark, slimmer EDIT/SAVE style", () => {
  test("black background, dark border, white text, 44px tall (the KYC height)", () => {
    const block = CSS.match(/\.btn-slim-dark,[\s\S]*?\{[^}]+\}/);
    assert.ok(block, ".btn-slim-dark rule exists");
    /* PM 2026-12-26: --st-ink is scoped under .st only, so the rule carries
       a global fallback - without it the button is white-on-white outside
       Settings and invisible (rhythm Edit bug). */
    assert.match(block[0], /background:\s*var\(--st-ink, var\(--accent\)\)/);
    assert.match(block[0], /border:\s*1px solid var\(--st-ink, var\(--accent\)\)/);
    assert.match(block[0], /color:\s*(#ffffff|var\(--st-ink-ink, #ffffff\))/);
    assert.match(block[0], /height:\s*44px/);
    assert.match(block[0], /min-height:\s*44px/);
  });

  test("it pairs with every base button class so it wins over .st-btn too", () => {
    assert.match(CSS, /\.btn\.btn-slim-dark,/);
    assert.match(CSS, /\.btn2\.btn-slim-dark,/);
    assert.match(CSS, /\.st-btn\.btn-slim-dark \{/);
  });

  test("hover stays dark", () => {
    const hover = CSS.match(/\.btn-slim-dark:hover,[\s\S]*?\{[^}]+\}/);
    assert.ok(hover, ".btn-slim-dark:hover rule exists");
    assert.match(hover[0], /background:\s*#26262c/);
    assert.match(hover[0], /color:\s*#ffffff/);
  });

  test("it never sets a width, so horizontal width is unchanged", () => {
    const block = CSS.match(/\.btn-slim-dark,[\s\S]*?\{[^}]+\}/);
    assert.ok(block);
    assert.doesNotMatch(block[0], /width/);
  });
});

describe("profile screen EDIT buttons", () => {
  test("both Edit links are dark and slim but keep minWidth 100", () => {
    const matches = PROFILE.match(/className="btn2 btn-slim-dark" style=\{\{ minWidth: 100 \}\}>Edit/g);
    assert.equal(matches?.length, 2);
  });
});

describe("profile edit screens SAVE buttons", () => {
  test("both Save buttons are dark and slim", () => {
    assert.match(PROFILE_EDIT, /className="btn btn-slim-dark">Save</);
    assert.match(PROFILE_EDIT_LIKES, /className="btn btn-slim-dark">Save</);
  });
});

describe("settings screen SAVE buttons", () => {
  test("all three Save buttons in Controls are dark and slim, still full width via .st-btn", () => {
    const matches = CONTROLS.match(/className="st-btn btn-slim-dark">Save</g);
    assert.equal(matches?.length, 3);
  });
});

describe("plan screen SAVE button", () => {
  test("the per-task Save is dark and slim", () => {
    assert.match(PLAN_ROW, /className="btn2 btn-slim-dark"/);
  });
});

describe("rhythm screen EDIT and SAVE buttons", () => {
  test("SlotCard: the card's Edit stays dark slim; the EDIT FORM has Cancel black, Save white", () => {
    assert.match(SLOT_CARD, /className="btn2 btn-slim-dark"[\s\S]{0,160}Edit/);
    /* PM 2026-12-26: in the editing form the pairing is inverted - Cancel is
       the black .btn, Save is the white .btn2. */
    assert.match(SLOT_CARD, /type="button" className="btn" style=\{\{ flex: 1 \}\} onClick=\{\(\) => setEditing\(false\)\}>Cancel</);
    assert.match(SLOT_CARD, /type="submit" className="btn2" style=\{\{ flex: 1\.4 \}\}>Save</);
  });

  test("AddSlot edit form: Cancel black, Save white", () => {
    assert.match(ADD_SLOT, /type="button" className="btn" style=\{\{ flex: 1 \}\} onClick=\{\(\) => setEditing\(false\)\}>Cancel</);
    assert.match(ADD_SLOT, /type="submit" className="btn2" style=\{\{ flex: 1\.4 \}\}>Save</);
  });
});

describe("PM 2026-12-26: loading screen matches the attached Loader UI", () => {
  test("the animated 'll' bars, colors, keyframes and texts are all in place", () => {
    const CSS = read("app/globals.css");
    assert.match(CSS, /@keyframes ally-loader-b \{\s*50% \{ transform: translateY\(-10px\); \}/);
    assert.match(CSS, /\.ally-loader-bar \{[\s\S]*?animation: ally-loader-b 1\.2s ease-in-out infinite;/);
    assert.match(CSS, /\.ally-loader-bar-2 \{ animation-delay: 0\.2s; \}/);
    assert.match(CSS, /prefers-reduced-motion: reduce\) \{\s*\.ally-loader-bar \{ animation: none; \}/);
    assert.match(CSS, /background: #fbfafb;/);
    assert.match(CSS, /color: #4a1228;/);
    /* PM 2026-12-26: the loader's font is the app-wide one (Tinos), same as
       the rest of the screens. */
    assert.match(CSS, /\.ally-loader \{[\s\S]*?font-family: var\(--font-body\);/);
    const C = read("components/AllyLoader.tsx");
    assert.match(C, /height: 56, background: "#e8557f"/);
    assert.match(C, /height: 48, background: "#e59a00"/);
    assert.match(C, /heading = "Just a moment"/);
    assert.match(C, /sub = "Ally is getting things ready for you\."/);
    const L = read("app/(app)/loading.tsx");
    assert.match(L, /<AllyLoader minHeight="70vh" \/>/);
    const H = read("app/(app)/home/loading.tsx");
    assert.match(H, /ally-just-onboarded/);
    assert.match(H, /Give us a moment\. Ally is finding picks for you\./);
  });
});

describe("PM 2026-12-27: the area-change loading card is the standard loader (animated ll) with the area subline", () => {
  test("FetchingNote renders the sm wordmark, the shared heading, and the area message", () => {
    const A = read("components/AreaSelect.tsx");
    assert.match(A, /className="working-overlay" role="status" aria-live="polite"/);
    assert.match(A, /ally-loader-logo ally-loader-logo-sm/);
    assert.match(A, /height: 28, background: "#e8557f"/);
    assert.match(A, /height: 24, background: "#e59a00"/);
    assert.match(A, /ally-loader-h">Just a moment</);
    assert.match(A, /Preparing a recommendation for \{name\} …/);
    assert.match(A, /neutral\?: boolean;/);
    /* the full-screen loaders are unchanged */
    const L = read("components/AllyLoader.tsx");
    assert.match(L, /height: 56, background: "#e8557f"/);
    assert.match(L, /heading = "Just a moment"/);
    const CSS = read("app/globals.css");
    assert.match(CSS, /\.ally-loader-logo-sm \{ height: 36px; font-size: 36px; gap: 3px; \}/);
    assert.match(CSS, /\.ally-loader-logo-sm \.ally-loader-bar \{ width: 7px; border-radius: 3\.5px; \}/);
  });
});
