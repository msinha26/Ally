/* PM 2026-12-21, two mockups (18323786436708352 and 18324184450990080):
   "Update the setting screen UI from check-in onwards ... so that the UI
   looks the same from check-in till delete" and "Update the UI of how
   others see you, KYC and how Ally reaches you sections ... so that the UI
   looks the same from check-in till delete", both followed by "ENSURE THAT
   NO BACKEND FUNCTIONALITY GETS BROKEN IN THIS PROCESS".

   So these tests are in two halves: the LOOK is one scope from top to
   bottom, and every field name, value and server action the screen posted
   before it is posted still. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", "src/frontend", p), "utf8");

const SETTINGS = read("app/(app)/settings/page.tsx");
const CONTROLS = read("app/(app)/me/Controls.tsx");
const CONNECTIONS = read("components/Connections.tsx");
const CSS = read("app/globals.css");

describe("the settings screen is one scope from the summary to the delete button", () => {
  test("the page carries the .st scope", () => {
    assert.match(SETTINGS, /<div className="wrap mid st">/);
  });

  test("every section is an .st-card (or the danger card at the foot)", () => {
    /* how others see you, check-ins, helper - all three in Controls. */
    assert.equal((CONTROLS.match(/className="st-card"/g) ?? []).length, 3);
    /* how Ally reaches you. */
    assert.match(CONNECTIONS, /<div id="connections" className="st-card">/);
    /* KYC, on the page itself. */
    assert.match(SETTINGS, /id="verification" className="st-card"/);
    /* and the delete card, pink, at the foot. */
    assert.match(SETTINGS, /<div className="st-danger">/);
  });

  test("one tick, one pill, one 44px button across the screen", () => {
    for (const src of [CONTROLS, CONNECTIONS, SETTINGS]) {
      assert.ok(!/accentColor: "var\(--accent-deep\)"/.test(src), "no leftover accent-coloured native checkbox");
    }
    assert.ok(!/className="btn2"/.test(CONTROLS), "the Save buttons are .st-btn now");
    assert.ok(!/className="btn2"/.test(CONNECTIONS), "the connect buttons are .st-btn now");
    assert.match(CSS, /\.st-check \{/);
    assert.match(CSS, /\.st-pill \{/);
    assert.match(CSS, /\.st-btn \{/);
    assert.match(CSS, /\.st-danger \{/);
  });

  test("the .st- block is SCOPED - every rule sits under .st", () => {
    const block = CSS.slice(CSS.indexOf("S15 - Settings, the .st- scope"));
    const selectors = block.match(/^\.[a-z-]+[^{]*\{/gm) ?? [];
    assert.ok(selectors.length > 20, "the block was found");
    for (const sel of selectors) {
      assert.ok(/^\.st[\s{.:,-]/.test(sel), `${sel.trim()} is inside the .st- scope`);
    }
  });
});

describe("no backend functionality is broken by the restyle", () => {
  test("the three forms still post to the same server actions", () => {
    assert.match(CONTROLS, /<form action=\{publicSummaryAction\} className="st-card">/);
    assert.match(CONTROLS, /<form action=\{helperOpenAction\} className="st-card">/);
    assert.match(CONTROLS, /<form action=\{checkinsAction\} className="st-card">/);
    assert.match(CONNECTIONS, /<form action=\{connectChannelAction\}/);
    assert.match(CONNECTIONS, /<form action=\{disconnectChannelAction\}/);
    assert.match(SETTINGS, /<form action=\{deleteAccountAction\}>/);
  });

  test("every field name the actions read is still posted", () => {
    for (const n of ["summary", "visible"]) assert.match(CONTROLS, new RegExp(`name="${n}"`));
    for (const n of ["open", "company", "companyFor", "questions"]) {
      assert.match(CONTROLS, new RegExp(`name="${n}"`));
    }
    for (const n of ["daily", "weekly", "preferredTime", "preferredDay", "channels"]) {
      assert.match(CONTROLS, new RegExp(`name="${n}"`));
    }
    assert.match(CONNECTIONS, /name="key"/);
    assert.match(CONNECTIONS, /name="value"/);
    /* The delete tick is still named and still required - the action also
       checks it server-side, because a form can be posted unrendered. */
    assert.match(SETTINGS, /name="confirm" value="yes" required/);
  });

  test("the three check-in channel values are unchanged, WhatsApp still disabled", () => {
    assert.match(CONTROLS, /\[\["whatsapp", "WhatsApp"\], \["email", "Email"\], \["app", "In the app"\]\]/);
    assert.match(CONTROLS, /disabled=\{v === "whatsapp"\}/);
  });

  test("the preferred-day options are the same nine the action maps", () => {
    for (const v of ["any", "weekend", "1", "2", "3", "4", "5", "6", "0"]) {
      assert.match(CONTROLS, new RegExp(`<option value="${v}">`));
    }
  });

  test("KYC still goes to /verify, and 'Why KYC?' opens a popup, not a jump", () => {
    assert.match(SETTINGS, /<Link href="\/verify" className="st-btn st-btn-dark"/);
    /* PM 2026-12-24: the "Why KYC?" button opens an in-place popup; the
       /verify#why anchor stays for direct links but is no longer the
       button's target. */
    assert.match(SETTINGS, /<WhyKycPopup \/>/);
    assert.ok(!/<Link href="\/verify#why"/.test(SETTINGS), "the Why KYC button is a popup now");
    assert.match(read("app/verify/page.tsx"), /<div id="why" className="card"/);
  });

  test("the local/server re-sync on every toggle survives", () => {
    assert.match(CONTROLS, /useEffect\(\(\) => \{ setOn\(visible\); \}, \[visible\]\);/);
    assert.match(CONTROLS, /useEffect\(\(\) => \{ setOn\(!stopped\); \}, \[stopped\]\);/);
    assert.match(CONTROLS, /useEffect\(\(\) => \{ setWho\(companyFor\); \}, \[companyFor\]\);/);
  });
});
