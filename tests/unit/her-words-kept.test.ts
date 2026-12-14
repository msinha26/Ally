import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { notedLines, sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* PM 2026-12-14, comparing her seventeen answers against her profile:
   "user said 1) she is friendly but introvert and 2) open to meeting
   someone who is mature enough and can guide me through interview
   process. BUT SUMMARY SECTION DISPLAYS A DIFFERENT INFO." */

const HER_ANSWER = "yes, someone who is mature enough and can guide me through interview process";

test("THE REPORT: a gender preference is never invented", () => {
  /* Three of the four options name a gender, so a plain yes still had
     to pick one - and it picked "preferably women" for someone who had
     said nothing about who. Gender is the one attribute Ally may never
     infer (constitution 3). */
  const out = sanitizeExtracted({ open_to_meet: "Yes, preferably women" } as never, {}, HER_ANSWER);
  assert.equal(out.open_to_meet, "Yes, open to both");
  assert.ok(!/women/i.test(notedLines(out).join(" ")), notedLines(out).join(" "));
});

test("a gender she DID name is kept", () => {
  const out = sanitizeExtracted(
    { open_to_meet: "Yes, preferably women" } as never, {}, "yes, preferably women please");
  assert.equal(out.open_to_meet, "Yes, preferably women");
  assert.match(notedLines(out).join(" "), /preferably women/);
});

test("a no is still a no", () => {
  const out = sanitizeExtracted({ open_to_meet: "Not right now" } as never, {}, "no thanks");
  assert.equal(out.open_to_meet, "Not right now");
  assert.deepEqual(notedLines(out), [], "declining is not a line about company");
});

test("THE REPORT: her own words about herself are kept, not replaced by a chip", () => {
  const out = sanitizeExtracted(
    { meeting_people: ["a friendly person but an introvert too"] } as never, {},
    "Personality wise, I am a friendly person but an introvert too");
  assert.match(out.meeting_people ?? "", /friendly person but an introvert/);
  /* And they are QUOTED, not lower-cased into the chip shape. */
  assert.match(notedLines(out).join(" "), /“a friendly person but an introvert too”/);
});

test("a chip still reads as a label, with no stray article", () => {
  const line = notedLines({
    meeting_people: "Quiet and thoughtful — I need my own space, small groups, real conversations",
  } as never)[0]!;
  assert.equal(line, "You'd describe yourself as quiet and thoughtful.");
  assert.ok(!/as a quiet/.test(line), "an adjective takes no article");
});

test("a drink is never read back as something she eats", () => {
  /* Her eating line ended "...chole bhature and MATCHA LOVER". */
  const line = notedLines({
    food_veg: "Hakka noodles | chole bhature | Matcha lover",
    food_drink: "matcha green tea person or black coffee person",
  } as never).find((l) => l.startsWith("You eat"))!;
  assert.match(line, /Hakka noodles/);
  assert.ok(!/matcha/i.test(line), line);
});

test("the live prompt is not contradictory about food and drink", () => {
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  /* It said "what they EAT" and, lower down, "a drink goes in here too". */
  assert.match(route, /What the answer says they EAT OR DRINK/);
  assert.ok(!/"What the answer says they eat, in THEIR words/.test(route));
});

test("the live prompt forbids inventing a gender, and says to keep a list whole", () => {
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const flat = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8").replace(/\s+/g, " ");
  assert.ok(flat.includes("NEVER INVENT A GENDER PREFERENCE"));
  assert.ok(flat.includes("KEEP A LIST WHOLE"), "four languages must come back as four");
  assert.ok(flat.includes("PUT THE DRINK ITSELF, NOT A LABEL FOR THE PERSON"));
});

test("the rupee symbol is a prefix, not a placeholder", () => {
  /* PM 2026-12-14: "WHEN USER ENTERS VALUE, THE RUPEE SYMBOL MUST NOT
     DISAPPEAR." As a placeholder the first keystroke erased it. */
  const page = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  const bare = page.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/placeholder=\{q\.type === "money" \? "₹" : ""\}/.test(bare),
    "a currency is a property of the field, not a hint that vanishes");
  assert.match(bare, /pointerEvents: "none"/);
  assert.match(bare, /₹/);
});
