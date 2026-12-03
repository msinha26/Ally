/* The profile text: the two review-screen summaries, pinned to natural
 * sentences. A label with a fragment after it ("Your weekends: napping
 * games") is form output, not a person — this test refuses it.
 *
 * Run: node --test tests/unit/profileText.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { buildParagraphs, buildPublic } from "../../src/frontend/lib/profileText.ts";

/* The exact shape of the live complaint (2026-12-03): a working
   professional, an accountant, terse typed fragments everywhere. If
   composition ever regresses to label-and-fragment output, this is the
   fixture that catches it. */
const FRAGMENTS: Record<string, string> = {
  name: "Meha",
  is_new: "Yes, I'm new here",
  occupation: "Working professional",
  profession: "Accountant",
  free_time: "going out for coffee",
  food_veg: "South Indian",
  food_drink: "cold coffee",
  passion: "talk to people educated",
  looking_for: "A quiet café | company",
  weekdays: "office work only hindi",
  weekends: "napping games",
  hopes: "company nice one",
  meeting_people: "The planner — I like knowing what's next | Quiet and thoughtful — I need my own space, small groups, real conversations",
  absolute_nos: "malls",
};

describe("the private profile reads like a person wrote it", () => {
  const paragraphs = buildParagraphs(FRAGMENTS);
  const text = paragraphs.join("\n\n");

  test("every line is a sentence, never a label with a fragment after it", () => {
    for (const line of text.split(/\n+/).flatMap((p) => p.split(/(?<=\.)\s+/))) {
      if (!line.trim()) continue;
      assert.ok(!/:/.test(line), `no label-colon lines, got: "${line}"`);
      assert.ok(/[.!?]$/.test(line), `every line ends as a sentence: "${line}"`);
    }
  });

  test("the fragments from the live run, as natural sentences", () => {
    assert.ok(text.includes("You're a working professional."), text);
    assert.ok(text.includes("Work-wise, you're an accountant."), text);
    assert.ok(text.includes("A free evening for you is going out for coffee."), text);
    assert.ok(text.includes("Food-wise, you're south indian."), text);
    assert.ok(text.includes("And to drink, it's cold coffee."), text);
    assert.ok(text.includes("You're passionate about talk to people educated."), text);
    assert.ok(text.includes("Right now, you're looking for a quiet café and company."), text);
    assert.ok(text.includes("A typical weekday for you is office work only hindi."), text);
    assert.ok(text.includes("Your weekends are napping games."), text);
    assert.ok(text.includes("What would make your stay comfortable and memorable for you is company nice one."), text);
    assert.ok(text.includes("You'd describe yourself as the planner, quiet and thoughtful."), text);
    assert.ok(text.includes("Ally will never suggest malls."), text);
  });

  test("the grammar bug is gone: no \"looking for from Ally\"", () => {
    assert.ok(!text.includes("looking for from Ally"), text);
  });

  test("a dislike said as a sentence keeps its words, re-voiced", () => {
    const said = buildParagraphs({ ...FRAGMENTS, absolute_nos: "I hate crowded malls" });
    assert.ok(said.join(" ").includes("You hate crowded malls."), said.join(" "));
  });

  test("a profession said as a sentence is kept as the sentence it is", () => {
    const said = buildParagraphs({ ...FRAGMENTS, profession: "I work as a product manager" });
    assert.ok(said.join(" ").includes("You work as a product manager."), said.join(" "));
  });
});

describe("the public summary is the person's own voice, in sentences", () => {
  test("the fragments from the live run, naturally", () => {
    const text = buildPublic(FRAGMENTS);
    assert.ok(text.includes("Work-wise, I'm an accountant."), text);
    assert.ok(text.includes("Right now, I'm looking for a quiet café and company."), text);
    assert.ok(text.includes("I'd say I'm the planner, quiet and thoughtful."), text);
    assert.ok(!/:/.test(text), `no label-colon fragments: "${text}"`);
    assert.ok(!/(^|\. )Accountant\./.test(text), `no bare noun standing alone: "${text}"`);
  });

  test("a profession said as a sentence is kept as the sentence it is", () => {
    const text = buildPublic({ ...FRAGMENTS, profession: "I work as a product manager" });
    assert.ok(text.includes("I work as a product manager."), text);
  });
});
