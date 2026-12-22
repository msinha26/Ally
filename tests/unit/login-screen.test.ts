/* The login screen shares the sign-up (landing) screen's look - same .lp
   scope, same header, same hero image, same lp-signup card chrome - but it
   is LOGIN ONLY: no sign-up option, link or button may exist on it. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const LOGIN = readFileSync(join(F, "app", "login", "page.tsx"), "utf8");
const LANDING = readFileSync(join(F, "app", "page.tsx"), "utf8");

describe("the login screen wears the sign-up screen's look", () => {
  test("same .lp scope and header as the landing page", () => {
    assert.match(LOGIN, /<div className="lp">/);
    assert.match(LOGIN, /className="lp-header"/);
    assert.match(LOGIN, /lp-container lp-header-inner/);
    assert.match(LANDING, /<div className="lp">/);
  });

  test("same hero image and illustration classes as the landing", () => {
    assert.match(LOGIN, /src="\/landing\/arrival\.jpg"/);
    assert.match(LOGIN, /className="lp-illus"/);
    assert.match(LOGIN, /className="lp-illus-img"/);
    assert.match(LOGIN, /lp-hero-grid/);
    assert.match(LOGIN, /className="lp-h1"/);
    assert.match(LOGIN, /className="lp-lead"/);
  });

  test("the form card uses the sign-up card's own chrome", () => {
    assert.match(LOGIN, /className="lp-signup"/);
    assert.match(LOGIN, /lp-signup-title/);
    assert.match(LOGIN, /lp-signup-sub/);
    assert.match(LOGIN, /lp-field/);
    assert.match(LOGIN, /lp-input/);
    assert.match(LOGIN, /className="lp-btn"/);
    assert.match(LOGIN, /lp-divider/);
  });
});

describe("the login screen is LOGIN ONLY", () => {
  test("no sign-up link, button or action anywhere on the screen", () => {
    assert.ok(!/signupAction/i.test(LOGIN), "no sign-up action is wired");
    assert.ok(!/href="\/"/.test(LOGIN), "no link back to the sign-up landing");
    assert.ok(!/I(?:'|&apos;)m new here/i.test(LOGIN), "no 'I'm new here' sign-up link");
    const noComments = LOGIN.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const noClasses = noComments.replace(/className="[^"]*"/g, "");
    assert.ok(!/sign\s*up|sign-up/i.test(noClasses.replace(/signed up with Google/gi, "")),
      "no sign-up wording in the rendered screen outside the Google hint (class names excluded)");
  });

  test("it still authenticates: the login action and the Google option remain", () => {
    assert.match(LOGIN, /action=\{loginAction\}/);
    assert.match(LOGIN, /Continue with Google/);
    assert.match(LOGIN, />Log in</);
  });
});
