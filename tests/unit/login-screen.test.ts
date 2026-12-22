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
  const SHELL = readFileSync(join(F, "components", "LandingShell.tsx"), "utf8");
  test("same .lp scope, header, hero image and classes - via the shared shell", () => {
    assert.match(SHELL, /<div className="lp">/);
    assert.match(SHELL, /className="lp-header"/);
    assert.match(SHELL, /lp-container lp-header-inner/);
    assert.match(SHELL, /src="\/landing\/arrival\.jpg"/);
    assert.match(SHELL, /className="lp-illus"/);
    assert.match(SHELL, /lp-hero-grid/);
    assert.match(SHELL, /className="lp-h1"/);
    assert.match(SHELL, /className="lp-lead"/);
    assert.match(LOGIN, /<LandingShell/);
    assert.match(LANDING, /<LandingShell/);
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

describe("the login screen carries the landing page's sections", () => {
  test("it renders through the shared LandingShell with both card slots", () => {
    assert.match(LOGIN, /<LandingShell/);
    assert.match(LOGIN, /heroCard=\{<LoginCard idPrefix="hero"/);
    assert.match(LOGIN, /finalCard=\{<LoginCard idPrefix="final"/);
    const SHELL = readFileSync(join(F, "components", "LandingShell.tsx"), "utf8");
    for (const section of ["lp-band-outer", "The 4 big questions", "Our core belief", "lp-band-quote", "lp-final", "lp-footer"]) {
      assert.ok(SHELL.includes(section), `the shared shell renders the landing section: ${section}`);
    }
    /* the landing page itself uses the same shell, so the two match */
    assert.match(LANDING, /<LandingShell/);
  });
});

describe("the login screen is login-only, with the one sign-up link", () => {
  test("no sign-up FORM or action - the only way to sign up is the link", () => {
    assert.ok(!/signupAction/i.test(LOGIN), "no sign-up action is wired on the login screen");
    const noComments = LOGIN.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const noClasses = noComments.replace(/className="[^"]*"/g, "");
    assert.ok(!/sign\s*up with email|sign\s*up/i.test(noClasses.replace(/signed up with Google/gi, "").replace(/sign-up card/gi, "")),
      "no sign-up wording or form outside the Google hint and the card class names");
  });

  test("'I am new here' below the Log in button links to the landing (sign-up) screen", () => {
    assert.match(LOGIN, /<p className="lp-account">\s*<Link href="\/">I am new here<\/Link>\s*<\/p>/);
    const noComments = LOGIN.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const btnAt = noComments.indexOf('className="lp-btn"');
    const linkAt = noComments.indexOf('I am new here');
    assert.ok(btnAt >= 0 && linkAt > btnAt, "the link sits below the Log in button");
  });

  test("it still authenticates: the login action and the Google option remain", () => {
    assert.match(LOGIN, /action=\{loginAction\}/);
    assert.match(LOGIN, /Continue with Google/);
    assert.match(LOGIN, />Log in</);
  });
});

describe("the Continue with Google button carries the Google G icon", () => {
  test("sign-up screen: both Google buttons (real flow and stub) have the icon left of the text", () => {
    const G = readFileSync(join(F, "components", "GoogleIcon.tsx"), "utf8");
    assert.match(G, /viewBox="0 0 48 48"/);
    for (const c of ["#FFC107", "#FF3D00", "#4CAF50", "#1976D2"]) assert.ok(G.includes(c), `G icon uses ${c}`);
    assert.equal((LANDING.match(/<GoogleIcon \/>/g) ?? []).length, 2, "hero + foot sign-up cards");
    assert.match(LANDING, /className="lp-btn-ghost">\s*<GoogleIcon \/>\s*<span>Continue with Google<\/span>/);
  });

  test("login screen: its Google buttons match", () => {
    assert.equal((LOGIN.match(/<GoogleIcon \/>/g) ?? []).length, 2, "hero + foot login cards");
    assert.match(LOGIN, /className="lp-btn-ghost">\s*<GoogleIcon \/>\s*<span>Continue with Google<\/span>/);
  });
});
