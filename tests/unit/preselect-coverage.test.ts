/* PM report 2026-12-10, verbatim: "Please pre-select every answer that the
   user has already given. Apply intelligence, and then you understand
   whether the user has answered this question previously or not, and then
   pre-select the answer." and "You must not do word-to-word match. You have
   to understand the meaning."

   This file is the GUARD for a whole family of defects, not one bug. Twice
   now a screen has offered a chip that the extraction could never produce -
   moved_reason's "staycation" and "homemaker", then gender's "Other" - and
   each time the symptom was identical: the person had already answered, the
   model honestly returned null because no allowed value fitted, and the
   screen came up blank. A per-question test never catches this, because
   every CODE does light a real chip; only walking the screen's own chip
   list against the model's allowed values does. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QUESTIONS, chipsOf, storedAsOption } from "../../src/frontend/lib/onboarding.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const route = readFileSync(join(F, "app/api/clarify/route.ts"), "utf8");

describe("a chip the extraction can never produce is a chip that never preselects", () => {
  /* The guard CHANGED on 2026-12-10, because the thing it guarded changed.
     It used to parse literal enum arrays out of the route and compare them
     with the screen's chips. The enums are no longer literal: each one is
     built with chipsOf("<key>"), reading the single catalogue that defines
     the chips, so a chip added to a screen is extractable the same day.
     Drift is now impossible BY CONSTRUCTION rather than merely detected,
     and what has to be defended is that construction - a hand-copied list
     creeping back in is exactly how moved_reason and gender broke. */
  const props = route.slice(route.indexOf("properties: {"));
  const fieldBody = (key: string): string | null => {
    const m = new RegExp(`^ {8}${key}: \\{([\\s\\S]*?)^ {8}\\},`, "m").exec(props);
    return m ? m[1] : null;
  };

  test("the schema is parseable at all (the guard must not pass vacuously)", () => {
    assert.ok(props.length > 0 && fieldBody("gender"), "gender field not found in the schema");
  });

  test("every CHOICE question the schema pins builds its enum from the catalogue", () => {
    const handCopied: string[] = [];
    for (const q of QUESTIONS) {
      if (q.type !== "choice" || !q.options) continue;
      const body = fieldBody(q.key);
      if (!body || !/enum:/.test(body)) continue;   // free text, or not pinned
      /* moved_reason is the one honest exception: it pins CODES, not chip
         sentences, because the stored value is a database enum. chipsOf
         cannot describe it, so its own round-trip test below is what
         defends it - every code must light a real chip, both ways. */
      if (q.key === "moved_reason") continue;
      if (!body.includes(`chipsOf("${q.key}")`))
        handCopied.push(`${q.key}: enum is a hand-copied list, which is how it drifts from the screen`);
    }
    assert.deepEqual(handCopied, []);
  });

  test("gender in particular, the 2026-12-10 report", () => {
    const g = QUESTIONS.find((x) => x.key === "gender")!;
    assert.deepEqual(g.options, ["Woman", "Man", "Other", "Prefer not to say"]);
    assert.deepEqual(chipsOf("gender"), g.options,
      "the schema and sanitize both read chipsOf, so this IS what the model may return");
    for (const chip of g.options!)
      assert.equal(sanitizeExtracted({ gender: chip } as never, {}).gender, chip,
        `${chip} must survive sanitize, or it can never preselect`);
  });

  test("a code-mapped question still round-trips to a real chip", () => {
    for (const code of ["job", "transfer", "study", "staycation", "homemaker", "other"])
      assert.ok(QUESTIONS.find((q) => q.key === "moved_reason")!.options!
        .includes(storedAsOption("moved_reason", code)), `${code} must light a real chip`);
  });
});

/* The ten fields added 2026-12-10. Until then the clarify schema had no
   field for them at all, so the model had nowhere to pin them and these
   screens could NEVER come back filled in - the bulk of the PM's report
   "Please pre-select every answer that the user has already given". */
describe("the ten questions that had no field at all now pin", () => {
  const single = ["is_new", "has_place", "stay_length", "anchor_nearer",
                  "open_to_meet", "checkin_ok", "helper_role"];

  for (const key of single) {
    test(`${key} keeps a value the screen itself offers`, () => {
      const chip = chipsOf(key)[0];
      assert.ok(chip, `${key} must have chips to pin against`);
      const out = sanitizeExtracted({ [key]: chip } as never, {});
      assert.equal((out as Record<string, unknown>)[key], chip);
    });
  }

  test("occupation, the homemaker case from the report", () => {
    assert.equal(sanitizeExtracted({ occupation: ["Homemaker"] } as never, {}).occupation, "Homemaker");
  });

  test("the office address is kept in their own words", () => {
    const addr = "Excellogics Tech Solutions Pvt Ltd, Kohima 797001";
    assert.equal(sanitizeExtracted({ anchor_address: addr } as never, {}).anchor_address, addr);
  });

  test("the spend ceiling is kept as digits, the shape the store reads", () => {
    assert.equal(sanitizeExtracted({ spend_max: "about Rs 500" } as never, {}).spend_max, "500");
  });

  test("a value outside the closed set is still dropped, never guessed", () => {
    assert.equal(sanitizeExtracted({ has_place: "Maybe one day" } as never, {}).has_place, undefined);
    assert.equal(sanitizeExtracted({ helper_role: "Sure why not" } as never, {}).helper_role, undefined);
  });

  test("an answer the person already gave is never overwritten", () => {
    const out = sanitizeExtracted({ stay_length: "Long term" } as never,
      { stay_length: "Short term, under four months" } as never);
    assert.equal(out.stay_length, undefined);
  });
});

/* The privacy line, held explicitly so a later pass cannot quietly cross it. */
describe("what the extraction must never reach for", () => {
  test("the name and the age band have no field in the schema", () => {
    const props = route.slice(route.indexOf("properties: {"));
    const keys = new Set([...props.matchAll(/^ {8}([a-z_]+): \{/gm)].map((m) => m[1]));
    assert.ok(!keys.has("name"),
      "identity never goes to a model call - the privacy rule, not an oversight");
    assert.ok(!keys.has("age_band"),
      "age is a private attribute; inferring it from free text is the guess rule 1 forbids");
  });
});
