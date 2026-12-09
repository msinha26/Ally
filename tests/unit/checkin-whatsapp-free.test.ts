/* PM rule 2026-12-09, verbatim: "Whatsapp has been removed from the app.
   hence Whatsapp must not be mentioned in the question"
   (screenshot: the Will you be OK if we check with you via WhatsApp or
   email... question with an Only on WhatsApp option).

   WhatsApp has been removed from the app's user-facing surfaces (the
   Connections row went first, PM 2026-12-08), but the check-in consent
   question still said "via WhatsApp or email" and offered an
   "Only on WhatsApp" option - naming a channel the app no longer has.
   The fix: the question text and its options name email (and the app
   itself) only. The backend WhatsApp integration stays intact, PM
   rule 2026-12-08, verbatim: "keep the bakend Whatsapp integration
   code intact." The answer's consumers follow: the profile line for
   a yes no longer names WhatsApp, and the dead "Only on WhatsApp"
   entry is removed (an old stored answer of that shape simply
   renders no line, the map is guarded). */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { questionByKey, QUESTIONS } from "../../src/frontend/lib/onboarding.ts";
import { buildParagraphs } from "../../src/frontend/lib/profileText.ts";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

beforeEach(() => {
  store.resetStore();
  const r = auth.createAccount({ email: "you@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
});

const PROFILE_TEXT = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "profileText.ts"), "utf8");
const ONBOARDING = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboarding.ts"), "utf8");

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the check-in consent question never mentions WhatsApp (PM rule 2026-12-09)", () => {
  test("the PM instruction is quoted verbatim at the changed site", () => {
    assert.match(ONBOARDING, /PM rule 2026-12-09, verbatim: "Whatsapp has been removed from the\s+app\. hence Whatsapp must not be mentioned in the question"/);
  });

  test("the question text names email only", () => {
    const q = questionByKey("checkin_ok")!;
    assert.equal(
      q.prompt,
      "Will you be OK if we check with you via email to get your feedback on our suggestions, to remind you of a scheduled plan, or to know how you are doing in general?",
    );
    assert.doesNotMatch(q.prompt, /whatsapp/i, "the question text has no WhatsApp");
  });

  test("the options are email, the app and yes - no WhatsApp option", () => {
    const q = questionByKey("checkin_ok")!;
    assert.deepEqual(q.options, ["Yes, that's fine", "Only on email", "No, in the app only"]);
    assert.ok(!q.options.some((o) => /whatsapp/i.test(o)), "no option names WhatsApp");
  });

  test("no onboarding question or option names WhatsApp anywhere", () => {
    for (const q of QUESTIONS) {
      assert.ok(!/whatsapp/i.test(q.prompt), `question ${q.key} mentions WhatsApp`);
      for (const o of q.options ?? []) {
        assert.ok(!/whatsapp/i.test(o), `option of ${q.key} mentions WhatsApp: ${o}`);
      }
      assert.ok(!/whatsapp/i.test(q.help ?? ""), `help of ${q.key} mentions WhatsApp`);
    }
  });
});

describe("the answer's consumers follow, and the backend integration stays intact", () => {
  test("the profile line for a yes names email only", () => {
    const rules = buildParagraphs({ checkin_ok: "Yes, that's fine" });
    const line = rules.find((r: string) => /checking in/.test(r));
    assert.ok(line, "a yes still renders its check-in line");
    assert.match(line, /on email/);
    assert.doesNotMatch(line, /whatsapp/i, "the line no longer names WhatsApp");
  });

  test("the dead Only on WhatsApp entry is gone from the map", () => {
    const body = stripComments(PROFILE_TEXT);
    assert.doesNotMatch(body, /"Only on WhatsApp"/);
    assert.doesNotMatch(body, /on WhatsApp or email/);
  });

  test("an old stored Only on WhatsApp answer renders no line, not a crash", () => {
    const rules = buildParagraphs({ checkin_ok: "Only on WhatsApp" });
    assert.ok(!rules.some((r: string) => /checking in/i.test(r)),
      "a legacy answer maps to nothing, the lookup is guarded");
  });

  test("the backend WhatsApp integration is untouched (PM rule 2026-12-08)", () => {
    const c = store.connectChannel("whatsapp", "+91 98765 43210");
    assert.equal(c.whatsapp.connected, true);
    assert.equal(c.whatsapp.numberHint, "•••• 3210");
    assert.equal(store.connections().whatsapp.connected, true);
  });
});
