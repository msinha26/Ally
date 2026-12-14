import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { applicableFor, chipsOf, storedAsOption } from "../../src/frontend/lib/onboarding.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* PM 2026-12-14 set the whole taxonomy, and what each reason makes Ally
   ask for. Every row below is one of hers. */

const ask = (a: Record<string, string>) => {
  const q = applicableFor(a).find((x) => x.key === "anchor_address");
  return q ? (q.promptFor?.(a) ?? q.prompt) : null;
};
const base = { has_place: "No", occupation: "Something else" };

test("someone else moved for work -> THAT person's office", () => {
  /* "parents, mother, father, brother, sister, husband, wife, friend,
     fiance, partner, son, daughter" - anyone. */
  for (const who of ["my mother", "my brother", "my wife", "my friend", "my partner", "my daughter"]) {
    const asked = ask({ ...base, moved_reason: "close_other", moved_for_who: who })!;
    assert.ok(asked, `nobody asked about ${who}'s office`);
    assert.match(asked, /office name and address/);
    assert.ok(asked.includes(who.replace("my ", "your ")), `${asked} should name ${who}`);
  }
});

test("their own job, or a transfer with the same office -> their own office", () => {
  assert.match(ask({ ...base, moved_reason: "job" })!, /What is your office name and address\?/);
  assert.ok(chipsOf("moved_reason").some((c) => /or my office moved me here/.test(c)),
    "a transfer within the same employer is the same question");
});

test("studies, including exam prep -> their own college", () => {
  assert.match(ask({ ...base, occupation: "Student", moved_reason: "study" })!, /college/);
});

test("medical treatment -> the HOSPITAL, not an office", () => {
  const own = ask({ ...base, moved_reason: "medical" })!;
  assert.match(own, /hospital or clinic name and address/);
  assert.ok(!/office/.test(own), own);
  /* It may be somebody else's treatment. */
  const hers = ask({ ...base, moved_reason: "medical", moved_for_who: "my mother" })!;
  assert.match(hers, /your mother's treatment/);
  assert.match(hers, /hospital or clinic/);
});

test("remote work for a while, freelancing, or just wanting to live here -> nothing is asked", () => {
  for (const reason of ["staycation", "freelance", "other"])
    assert.equal(ask({ ...base, moved_reason: reason }), null,
      `${reason} must not ask for an office, college or hospital`);
});

test("every chip pins a code, and every code lights its own chip", () => {
  for (const chip of chipsOf("moved_reason")) {
    const code = sanitizeExtracted({ moved_reason: chip } as never, {}).moved_reason;
    assert.ok(code, `the chip "${chip}" pins no code`);
    assert.equal(storedAsOption("moved_reason", code!), chip, `"${chip}" does not round-trip`);
  }
});

test("the schema offers exactly one code per chip", () => {
  /* It had drifted twice before: four codes for six chips, then six for
     seven. A chip with no code cannot be preselected; a code with no
     chip lights nothing. */
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  const en = /moved_reason: \{[\s\S]*?enum: \[([\s\S]*?)\]/.exec(route)![1];
  const codes = [...en.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.equal(codes.length, chipsOf("moved_reason").length);
  assert.ok(codes.includes("medical") && codes.includes("freelance"));
});

test("the live prompt carries the taxonomy, so the model picks the code that asks the right thing", () => {
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const flat = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8").replace(/\s+/g, " ");
  assert.ok(flat.includes("WHY SOMEBODY MOVED DECIDES WHAT ALLY ASKS NEXT"));
  assert.ok(flat.includes("prolonged medical treatment, theirs or somebody else's -> medical"));
  assert.ok(flat.includes("no job, or freelancing now -> freelance"));
  assert.ok(flat.includes("asks somebody for an office they do not have"));
});
