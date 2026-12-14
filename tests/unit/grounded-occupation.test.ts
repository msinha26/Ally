import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { notedLines, sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* PM report 2026-12-14: "FIX BUG - IF USER DID NOT MENTION IN 'TELL ME
   ABOUT YOURSELF' THAT HE IS STUDENT, DO NOT SHOW STUDENT HERE."

   He is preparing for UPSC and attends no college. The model read that
   as Student, the notice told him "You're a student", and - worse - what
   a person DOES decides which questions they are asked next, so the
   inference cost him a wrong screen as well as a wrong sentence.

   The fix is not a keyword rule about what the words mean (PM
   2026-12-04 forbids that). The model must CITE the words that say it,
   and the app checks the quote is really in the answer. */

const UPSC = "I moved here because my parents moved for work. I am preparing for the UPSC exam.";

test("THE REPORT: an occupation the answer never states is not pinned", () => {
  const out = sanitizeExtracted(
    { occupation: ["Student"], occupation_grounds: [] } as never, {}, UPSC,
  );
  assert.equal(out.occupation, undefined, "he never said he is a student");
  assert.deepEqual(notedLines(out), [], "and the notice must not tell him he is one");
});

test("a quote the model invented does not ground it either", () => {
  const out = sanitizeExtracted(
    { occupation: ["Student"], occupation_grounds: ["i am a student"] } as never, {}, UPSC,
  );
  assert.equal(out.occupation, undefined, "those words are not in his answer");
});

test("an occupation he DID state is pinned, and read back", () => {
  const said = "i work as a content writer for a fintech";
  const out = sanitizeExtracted(
    { occupation: ["Working professional"], occupation_grounds: ["i work as a content writer"] } as never,
    {}, said,
  );
  assert.equal(out.occupation, "Working professional");
  assert.ok(notedLines(out).some((l) => /working professional/i.test(l)));
});

test("the quote is matched past case, punctuation and spacing", () => {
  const said = "I'm a  STUDENT at NLS, second year.";
  const out = sanitizeExtracted(
    { occupation: ["Student"], occupation_grounds: ["i'm a student"] } as never, {}, said,
  );
  assert.equal(out.occupation, "Student", "punctuation is not what makes a quote real");
});

test("a one or two letter 'quote' grounds nothing", () => {
  const out = sanitizeExtracted(
    { occupation: ["Student"], occupation_grounds: ["a"] } as never, {}, UPSC,
  );
  assert.equal(out.occupation, undefined);
});

test("storage hygiene alone still works for callers with no answer text", () => {
  /* The chip-validation tests pass no answer; they are about the option
     list, not about grounding. */
  assert.equal(sanitizeExtracted({ occupation: ["Homemaker"] } as never, {}).occupation, "Homemaker");
  assert.equal(sanitizeExtracted({ occupation: ["Astronaut"] } as never, {}).occupation, undefined);
});

test("the field is required of the model and explained in the live prompt", () => {
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  assert.match(route, /occupation_grounds: \{/);
  assert.match(route, /"occupation_grounds",/, "a field not in `required` may simply be omitted");
  assert.match(route, /sanitizeExtracted\(raw, answers, answer\)/, "the answer must reach the check");

  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const prompt = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8");
  assert.match(prompt, /DO NOT INFER WHAT SOMEBODY DOES/);
  assert.match(prompt, /preparing for the UPSC exam" is NOT "Student"/,
    "the live defect is named, so it cannot come back quietly");
});

/* PM report 2026-12-14: "USER HAD MENTIONED COCONUT WATER AND NORMAL
   WATER TOO IN 'TELL ME ABIUT YOURSELF'. IT MUST BE DISPLAYED AS
   SELECTED HERE" - the eating screen, whose chips already hold Coffee
   lover, Tea lover, Green tea and Black coffee. */
test("a drink they named is kept on the eating screen's own answer", () => {
  const out = sanitizeExtracted(
    { food_veg: ["pani puri", "coconut water", "normal water"] } as never, {},
    "i love pani puri, and i drink coconut water and normal water",
  );
  for (const want of ["pani puri", "coconut water", "normal water"])
    assert.ok((out.food_veg ?? "").includes(want), `${want} must survive to the screen`);
});

test("but the notice does not say you EAT a drink", () => {
  const lines = notedLines({
    food_veg: "Pani puri | Coconut water",
    food_drink: "Coconut water",
  } as never);
  const eats = lines.find((l) => l.startsWith("You eat"))!;
  assert.match(eats, /Pani puri/);
  assert.ok(!/Coconut water/i.test(eats), "a drink belongs to the drink line, not the eating one");
});

test("the prompt tells the model drinks belong there too", () => {
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const prompt = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8");
  assert.match(prompt, /A DRINK THEY NAME GOES IN food_veg TOO/);
});
