import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildParagraphs, buildPublic } from "../../src/frontend/lib/profileText.ts";

/* PM 2026-12-14: "COMPARE PROFILE, USER INPUT and SUMMARY. ... View all
   the inconsistencies and fix them."

   Her seventeen answers, as she wrote them. Each test below is one
   thing the profile or the summary said that she did not. */

const HERS = {
  name: "billu sinha", city: "Sairang", moved_from: "Ambala, Haryana",
  is_new: "Yes, I'm new here", stay_length: "Long term", has_place: "No",
  home_area: "Dawrpui Vengthar | Mission Veng",
  languages: "English | Hindi | Bengali | Punjabi",
  marital_status: "Single",
  profession: "preparing for competitive exams",
  native_place: "Dumka, Jharkhand",
  food_veg: "pani puri | gulab jamun | ice cream | chole kulche",
  food_drink: "coconut water and normal water",
  weekdays: "study for competitive exam",
  weekends: "go out for coffee or discuss with friend how to solve the exam question",
  free_time: "spending time with my siblings",
  passion: "watching podcast",
  meeting_people: "Introvert with exceptions",
  looking_for: "what's happening around | help with setting up home",
};

const profile = () => buildParagraphs(HERS).join("\n");
const summary = () => buildPublic(HERS);

test("the summary does not print the stored separator", () => {
  /* It read "staying in Dawrpui Vengthar | Mission Veng". */
  assert.ok(!summary().includes(" | "), summary());
  /* CHANGED 2026-12-14: several areas are where someone is LOOKING,
     not where they live - "USER CAN'T STAY IN SO MANY PLACES. USER ONLY
     SPECIFIED PREFERRED AREA". One area still reads "staying in". */
  assert.match(summary(), /I'm looking at Dawrpui Vengthar and Mission Veng\./);
});

test("an activity is not a job title - no stray article", () => {
  /* "Work-wise, you're A preparing for competitive exams." */
  assert.ok(!/\ba preparing\b/i.test(profile()), profile());
  assert.ok(!/\ba preparing\b/i.test(summary()), summary());
  assert.match(profile(), /Work-wise, you're preparing for competitive exams\./);
});

test("a dish is something you love, not something you are", () => {
  /* "Food-wise, you're pani puri, gulab jamun, ice cream and chole kulche." */
  assert.ok(!/you're pani puri/i.test(profile()), profile());
  assert.match(profile(), /When it comes to food, you love pani puri/);
});

test("a diet IS something you are, and still reads that way", () => {
  const veg = buildParagraphs({ ...HERS, food_veg: "Veg only" }).join("\n");
  assert.match(veg, /Food-wise, you're veg only\./);
});

test("both at once get a sentence each", () => {
  const both = buildParagraphs({ ...HERS, food_veg: "Veg only | pani puri" }).join("\n");
  assert.match(both, /Food-wise, you're veg only\./);
  assert.match(both, /When it comes to food, you love pani puri\./);
});

test("a bare verb takes its 'to'", () => {
  /* "On my time off, I like go out for coffee..." */
  assert.ok(!/I like go out/i.test(summary()), summary());
  assert.match(summary(), /I like to go out for coffee/);
});

test("a gerund does not", () => {
  const s = buildPublic({ ...HERS, weekends: "napping and playing games" });
  assert.match(s, /I like napping and playing games/);
  assert.ok(!/I like to napping/i.test(s));
});

test("a noun phrase does not either", () => {
  const s = buildPublic({ ...HERS, weekends: "coffee with friends" });
  assert.match(s, /I like coffee with friends/);
});

test("nothing claims she is a student - she said she is not one", () => {
  /* occupation is absent from her answers because she denied it. The
     grounding check (clarify.ts) is what keeps it absent; this pins
     that nothing downstream puts it back. */
  assert.ok(!/you're a student/i.test(profile()), profile());
  assert.ok(!/a student/i.test(summary()), summary());
});

test("the live prompt says a denial is not evidence", () => {
  /* Grounding proves a quote is IN the answer. It cannot prove the
     quote SUPPORTS the claim, and must not try - so the prompt carries
     it, with her own sentence as the example. */
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const prompt = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8");
  assert.match(prompt, /A DENIAL IS NOT EVIDENCE/);
  assert.match(prompt, /not a student too/);
});

test('"Use my home area" is gone - that question was never asked', () => {
  const src = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
  const bare = src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/Use my home area/.test(bare),
    "onboarding asks which areas someone is CONSIDERING, never where they live");
  assert.ok(!/homeAreaId/.test(bare), "and the prop it needed is gone with it");
});
