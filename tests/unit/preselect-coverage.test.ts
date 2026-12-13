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
import { QUESTIONS, storedAsOption } from "../../src/frontend/lib/onboarding.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const route = readFileSync(join(F, "app/api/clarify/route.ts"), "utf8");

/** Each schema field that pins a CLOSED set, with the values it allows. */
function schemaEnums(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const props = route.slice(route.indexOf("properties: {"));
  for (const m of props.matchAll(/^ {8}([a-z_]+): \{([\s\S]*?)^ {8}\},/gm)) {
    const [, key, body] = m;
    const e = /enum: \[([^\]]*)\]/.exec(body);
    if (!e) continue;
    out.set(key, [...e[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]));
  }
  return out;
}

describe("a chip the extraction can never produce is a chip that never preselects", () => {
  const enums = schemaEnums();

  test("the schema is readable at all (the parse itself is load-bearing)", () => {
    assert.ok(enums.size > 0, "no enum fields parsed - the guard would pass vacuously");
    assert.ok(enums.has("gender"), "gender is an enum field");
  });

  test("every chip of every CHOICE question its schema pins is reachable", () => {
    const broken: string[] = [];
    for (const q of QUESTIONS) {
      if (q.type !== "choice" || !q.options) continue;
      const allowed = enums.get(q.key);
      if (!allowed) continue;        // free text, pinned and tested elsewhere
      /* Through storedAsOption, which is exactly what the screen does: some
         questions pin the chip sentence itself, others pin a CODE that maps
         to one (moved_reason). Either way the chip must be reachable. */
      const reachable = new Set(allowed.map((v) => storedAsOption(q.key, v)));
      for (const chip of q.options)
        if (!reachable.has(chip))
          broken.push(`${q.key}: "${chip}" is on screen but no allowed value reaches it`);
    }
    assert.deepEqual(broken, [],
      "a person whose answer is one of these is asked again for what they already said");
  });

  test("gender in particular offers all four, the 2026-12-10 report", () => {
    const g = QUESTIONS.find((q) => q.key === "gender")!;
    assert.deepEqual(g.options, ["Woman", "Man", "Other", "Prefer not to say"]);
    for (const chip of g.options!)
      assert.ok(enums.get("gender")!.includes(chip), `the model cannot return ${chip}`);
  });
});
