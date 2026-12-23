import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  applicableFor, otherMover, otherMoverWorks, possessiveOther,
} from "../../src/frontend/lib/onboarding.ts";

/* PM report 2026-12-14. The persona no chip covered: someone preparing
   for UPSC, who moved because their PARENTS moved for work.

   "The current user is neither a professional, neither a homemaker, and
   neither a student. ... the question that is shown here is, do you
   want to live in an area 10 kilometers from your office or college,
   which is incorrect. ... So in such cases, this question becomes wrong
   to be asked. Rather, AI must always read what the user said as the
   reason why he's moving. ... It could be father, it could be
   boyfriend, it could be parents, it could be mother, whoever moved.
   ... So we have to read the Tell Me About Yourself to frame the
   question here." */

const promptOf = (key: string, a: Record<string, string>) => {
  const q = applicableFor(a).find((x) => x.key === key);
  return q ? (q.promptFor?.(a) ?? q.prompt) : null;
};

const UPSC = { has_place: "No", occupation: "Something else", moved_reason: "other", moved_for_who: "my parents" };

test("THE REPORT: the UPSC aspirant is not asked about an office or college they do not have", () => {
  const asked = promptOf("anchor_nearer", UPSC)!;
  assert.ok(asked, "the question is still asked - they do have somewhere to be near");
  assert.ok(!/your office or college/.test(asked),
    `it must not name two things they do not have: "${asked}"`);
  assert.match(asked, /your parents work/, "it names whoever actually moved");
  assert.match(asked, /10 km/, "and still asks the 10 km question");
});

test("the address question names them too", () => {
  assert.equal(
    promptOf("anchor_address", UPSC),
    "Since you moved for your parents' work, what is your parents' office name and address in your new city?",
  );
});

test("THE CORRECTION: a FRIEND is whoever moved, just as much as family", () => {
  /* She wrote "my friend got a job here" and was never asked where that
     job is: moved_for_who's examples were all family or a partner, and
     the office question applies only when that field is filled. */
  const hers = { has_place: "No", occupation: "Currently not working",
                 moved_reason: "close_other", moved_for_who: "my friend" };
  assert.equal(promptOf("anchor_address", hers),
    "Since you moved for your friend's work, what is your friend's office name and address in your new city?");
  assert.match(promptOf("anchor_nearer", hers)!, /where your friend works/);
});

test("whoever moved: father, fiance, uncle, mother", () => {
  for (const [who, expected] of [
    ["my father", "your father's"],
    ["my fiance", "your fiance's"],
    ["my uncle", "your uncle's"],
    ["my mother", "your mother's"],
    ["my parents", "your parents'"],
  ] as const)
    assert.equal(possessiveOther(who), expected);
});

test("their own word for the person is kept, not translated", () => {
  /* A fiance is not a "partner"; parents are not "family". */
  assert.equal(otherMover("my fiance"), "your fiance");
  assert.equal(otherMover("my parents"), "your parents");
});

test("the verb agrees with who moved", () => {
  assert.equal(otherMoverWorks("my parents"), "your parents work");
  assert.equal(otherMoverWorks("my father"), "your father works");
  /* A singular word that ends in s is not a plural. */
  assert.equal(otherMoverWorks("my boss"), "your boss works");
  assert.equal(possessiveOther("my boss"), "your boss's");
});

test("with NOBODY named and no office or college, the question is not asked at all", () => {
  const nothing = { has_place: "No", occupation: "Something else", moved_reason: "other" };
  assert.equal(promptOf("anchor_nearer", nothing), null,
    "there is nothing to be near, so asking is the bug");
  assert.equal(promptOf("anchor_address", nothing), null);
});

test("a student and a professional still get their own wording", () => {
  assert.match(promptOf("anchor_nearer", { has_place: "No", occupation: "Student" })!,
    /near your college\?/);
  assert.match(promptOf("anchor_nearer", { has_place: "No", occupation: "Working professional" })!,
    /near your office\?/);
});

test("an address already given still wins the wording", () => {
  const withAddress = { ...UPSC, anchor_address: "Regus, 3rd Floor - 160017" };
  assert.match(promptOf("anchor_nearer", withAddress)!, /Regus/,
    "the place they named beats any inference about who moved");
});

test("the spouse chip still works for someone who named nobody", () => {
  assert.match(
    promptOf("anchor_address", { has_place: "No", occupation: "Homemaker", moved_reason: "transfer" })!,
    /your spouse's office name and address/,
  );
});

test("the field is required of the model, and described in the live prompt", () => {
  const route = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  assert.match(route, /moved_for_who: \{/);
  assert.match(route, /"moved_for_who",/, "a field not in `required` may simply be omitted");

  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const prompt = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8");
  assert.match(prompt, /moved_for_who/, "the model must be told what to put there");
  /* The prompt is hard-wrapped, so a sentence spans lines. */
  const flat = prompt.replace(/\s+/g, " ");
  assert.ok(flat.includes('a fiance is not a "partner"'),
    "keep their own word for the person");
  /* PM 2026-12-14: "LAST SESSION WAS OF USER WHOSE FRIEND HAD MOVED FOR
     JOB NOT FIANCE." Every example was family or a partner, so a friend
     mapped to nothing and the office question never applied. */
  assert.ok(flat.includes('"my friend got a job here" is "my friend"'),
    "anyone they name counts, not only family");
});
