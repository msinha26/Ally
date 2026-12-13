/* The two things that hold a person on an onboarding question which are
   NOT "you were vague", both from PM rules of 2026-12-10.

   1. INAPPROPRIATE LANGUAGE, verbatim: "in case he uses any sexual,
      derogatory, harmful, then in that case we have to strictly tell the
      user this language is not allowed on the platform. Kindly use
      appropriate language." A different thing from a vague answer, and it
      may not be dressed as one - a vague answer is invited to say more,
      this is told no.

   2. AN ADDRESS THE MAP CANNOT FIND, verbatim: "This is a complete VALID
      address. The message should not be prompted. Only when company name
      and address are incorrect i.e cannot be found on map using backed
      search, as the user to provide nearest landmark or pin code." The AI
      review has never seen Kohima and cannot tell a real address there
      from a vague one; its verdict is not asked for on that question. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { abusiveLanguageCheck } from "../../src/frontend/lib/rules.ts";
import { checkAnchorAddress, addressStubForTests, setAddressClientForTests } from "../../src/frontend/lib/integrations/address.ts";

const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
  "app", "onboarding", "page.tsx"), "utf8");

describe("inappropriate language is refused, not re-asked", () => {
  test("the refusal is the PM's exact wording, in both halves", () => {
    assert.ok(PAGE.includes("This language is not allowed on the platform."));
    assert.ok(PAGE.includes("Kindly use appropriate language."));
  });

  test("the PM instruction is quoted verbatim at the changed site", () => {
    assert.ok(PAGE.includes("we have to strictly tell the user this language is not"));
  });

  test("it is NOT the vague wording, and it is not styled as a nudge", () => {
    const at = PAGE.indexOf("This language is not allowed on the platform.");
    const near = PAGE.slice(at - 400, at + 200);
    assert.ok(/"danger"/.test(near), "a refusal is not a warning");
    assert.ok(!/didn't answer the question/.test(near),
      "it must never be dressed as a vague answer");
  });

  test("it runs BEFORE the answer is stored or sent to any model", () => {
    const check = PAGE.indexOf("rules.abusiveLanguageCheck(stored)");
    assert.ok(check > 0, "the check must be on the commit path");
    assert.ok(check < PAGE.indexOf("clarifyAnswer(q.key"),
      "nothing abusive may reach a model call or the store");
  });

  test("the rule itself lives in code, never in a prompt (constitution 6)", () => {
    assert.equal(abusiveLanguageCheck("I like stitching and crochet").decision, "allow");
    assert.equal(abusiveLanguageCheck("you are a bitch").decision, "block", "derogatory");
    assert.equal(abusiveLanguageCheck("send nudes").decision, "block", "sexual");
    assert.equal(abusiveLanguageCheck("").decision, "allow", "an empty answer is not abuse");
  });

  test("it does NOT borrow the chat's location-probe rule", () => {
    /* "your address" is in LOCATION_PROBE, which exists to stop one person
       prying at another's home. The office question ASKS for an address, so
       applying it here would refuse the very answer the screen wanted. */
    assert.equal(abusiveLanguageCheck("your address is wrong").decision, "allow");
    assert.equal(
      abusiveLanguageCheck("Excellogics Tech Solutions Pvt Ltd, Kohima 797001").decision,
      "allow", "a real office address is never refused");
  });

  test("the notice can say what actually happened", () => {
    assert.ok(PAGE.includes("retryTitle"), "the heading is no longer hard-coded");
    assert.ok(PAGE.includes('retryTitle ?? "That didn\'t answer the question yet."'),
      "the vague wording stays the default for a genuinely vague answer");
  });
});

describe("an address is judged by the map, not by the review", () => {
  test("the anchor question does not use the vague verdict at all", () => {
    const at = PAGE.indexOf('if (q.key === "anchor_address")');
    assert.ok(at > 0, "the anchor answer takes its own path");
    assert.ok(at < PAGE.indexOf('r.verdict === "vague"'),
      "the map check runs instead of the verdict, not after it");
  });

  test("a complete address passes", async () => {
    setAddressClientForTests(addressStubForTests);
    const r = await checkAnchorAddress(
      "Excellogics Tech Solutions Pvt Ltd, STPI Kohima Centre, Kohima, Nagaland 797001", "Kohima");
    assert.equal(r.ok, true, "a valid address must never be sent back");
    setAddressClientForTests(null);
  });

  test("a PIN alone locates it well enough", async () => {
    setAddressClientForTests(addressStubForTests);
    assert.equal((await checkAnchorAddress("797001", "Kohima")).ok, true);
    setAddressClientForTests(null);
  });

  test("an empty answer does not pass", async () => {
    setAddressClientForTests(addressStubForTests);
    assert.equal((await checkAnchorAddress("   ", "Kohima")).ok, false);
    setAddressClientForTests(null);
  });

  test("the ask is for a landmark or a pin code, not for 'a bit more'", () => {
    assert.ok(PAGE.includes("Add the nearest landmark or the pin code"));
    assert.ok(PAGE.includes("Ally couldn't find that on the map."));
  });

  test("a lookup that FAILS never holds the person up", async () => {
    setAddressClientForTests({ async find() { throw new Error("quota"); } });
    assert.equal((await checkAnchorAddress("anything at all", "Kohima")).ok, true,
      "Ally's outage is not the person's fault");
    setAddressClientForTests(null);
  });

  test("no coordinate is returned, by shape (R-05)", async () => {
    setAddressClientForTests(addressStubForTests);
    const r = await checkAnchorAddress("Infosys, Bengaluru 560100", "Bengaluru");
    assert.deepEqual(Object.keys(r), ["ok"], "there is no field for a point to survive in");
    setAddressClientForTests(null);
  });
});
