/* The language display (PM rule 2026-12-09, verbatim: "Language data is
   incorrect: remove (conversational), also fix why invalid language such
   as pa and bn is shown").

   Pinned here so none of it can drift:
   1. No level is ever shown: "(conversational)" is gone from every
      screen. The stored level stays a conservative floor behind the
      scenes; the display names the language and nothing else.
   2. The raw codes "pa" and "bn" were never invalid - the name MAP was
      incomplete, because the profile screen kept a partial map of its
      own while onboarding can store twelve languages. There is ONE
      shared map now, and it covers every language the onboarding answer
      can store, so no code ever renders in place of a name. */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { languageLine, LANG } from "../../src/frontend/lib/format.ts";

const SRC = join(import.meta.dirname, "../../src/frontend");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `lang-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

beforeEach(() => {
  store.resetForTests?.();
  asNewcomer();
});

describe("no level is shown (PM: \"remove (conversational)\")", () => {
  test("languageLine names the language and nothing else", () => {
    const line = languageLine([{ code: "hi", level: "conversational" }, { code: "en", level: "fluent" }]);
    assert.equal(line, "Hindi, English");
    assert.ok(!line.includes("("), "a level still leaks into the display");
  });

  test("the profile screen and the trust card render through the shared line", () => {
    const profilePage = readFileSync(join(SRC, "app/(app)/profile/page.tsx"), "utf8");
    assert.ok(!profilePage.includes("(l.level)"), "the profile screen still appends the level");
    assert.ok(!/const LANG/.test(profilePage), "the profile screen still keeps a language map of its own");
    assert.match(profilePage, /languageLine\(m\.languages\)/);
    const trust = readFileSync(join(SRC, "components/Trust.tsx"), "utf8");
    assert.match(trust, /languageLine\(person\.languages\)/);
  });
});

describe("every code the onboarding can store has a name (PM: pa and bn were raw codes)", () => {
  test("the shared map covers the store's whole closed set", () => {
    /* store.ts's name-to-code map is the closed set; every code it can
       produce must have a name here, or a raw code reaches the screen. */
    const storeSource = readFileSync(join(SRC, "lib/store.ts"), "utf8");
    const codeMapMatch = storeSource.match(/const CODE: Record<string, string> = \{([\s\S]*?)\};/);
    assert.ok(codeMapMatch, "the store's language code map moved; update this pin");
    const codes = [...codeMapMatch[1].matchAll(/: "([a-z]{2})"/g)].map((m) => m[1]);
    assert.ok(codes.length >= 12, `unexpectedly few language codes: ${codes.join(",")}`);
    for (const code of codes) {
      assert.ok(LANG[code], `code ${code} has no name; it would render raw`);
    }
  });

  test("a real Punjabi and Bengali answer renders as names, through the real flow", () => {
    store.applyOnboardingAnswers({ languages: "Punjabi | Bengali" }, "");
    const me = store.meView();
    const codes = me.languages.map((l) => l.code).sort();
    assert.deepEqual(codes, ["bn", "pa"]);
    const line = languageLine(me.languages);
    assert.equal(line, "Punjabi, Bengali");
    assert.doesNotMatch(line, /pa\b|bn\b|\(/, "a raw code or a level still leaks");
  });
});
