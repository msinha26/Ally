import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as rules from "../../src/frontend/lib/rules.ts";
import { toGoogleTypes } from "../../src/frontend/lib/integrations/places.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* PM 2026-12-14: "if the user said that I like to paint, then we can
   suggest painting schools. If the user likes dancing, we can suggest
   dancing centers. If the user says that she's religious or she's
   spiritual or she does meditation, then maybe we can recommend Shri
   Shri Art of Living Center ... if the user says, I like coffee, I like
   green tea, then ... cafes where she can find matcha ... AI MUST
   INTELLIGENTLY RECOMMEND." */

test("the tag is a closed set the model fills, not a keyword rule", () => {
  assert.equal(sanitizeExtracted({ interest_places: ["art", "coffee_tea"] } as never, {}).interest_places,
    "art | coffee_tea");
  assert.equal(sanitizeExtracted({ interest_places: ["astrophysics"] } as never, {}).interest_places, undefined);
  /* Nothing in the app reads her sentences to decide (PM 2026-12-04). */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = store.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/passion[^\n]*\/(paint|dance|yoga)/i.test(bare));
});

test("the PM's own four examples each reach a kind of place", () => {
  for (const [tag, want] of [
    ["art", "art"],
    ["dance", "dance"],
    ["yoga_meditation", "yoga or meditation"],
    ["coffee_tea", "cafe"],
  ] as const)
    assert.ok(rules.interestCategories([tag]).includes(want),
      `${tag} -> ${rules.interestCategories([tag]).join(", ")}`);
});

test("coffee and green tea mean somewhere to drink it AND somewhere to buy it", () => {
  const c = rules.interestCategories(["coffee_tea"]);
  assert.ok(c.includes("cafe") && c.includes("tea house") && c.includes("grocery"), c.join(", "));
});

test("a place of worship is offered only when they say faith, never for meditation", () => {
  assert.ok(rules.interestCategories(["faith"]).includes("place of worship"));
  assert.ok(!rules.interestCategories(["yoga_meditation"]).includes("place of worship"),
    "meditating is not a statement about religion");
});

test("every interest category maps to a real Google type", () => {
  /* Checked against the live API: gurdwara, meditation_center and
     music_school are NOT in Google's table, and one bad type fails the
     whole call - not just that type. */
  const all = Object.values(rules.INTEREST_CATEGORIES).flat();
  for (const c of all)
    assert.ok(toGoogleTypes([c]).length > 0, `"${c}" maps to no Google type`);
});

test("several interests combine without repeats", () => {
  const both = rules.interestCategories(["art", "crafts"]);
  assert.equal(new Set(both).size, both.length);
});

test("saying nothing asks for nothing", () => {
  assert.deepEqual(rules.interestCategories([]), []);
});

test("a niche kind gets its OWN call, and only when the rail lacks it", () => {
  /* Two measured facts, both live: a single call returns the most
     prominent places across every type it is given, so a vet or an art
     studio never outranks a supermarket; and putting the niche kinds in
     the rail's own call diluted it so badly that five picks became one.
     So: separate call, and only the kinds the rail does not already
     ask for. */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = store.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /const householdCats = req\.nicheCategories \?\? \[\];/);
  assert.match(bare, /includedTypes: householdCats/);
  assert.match(bare, /function nicheOf\(base: string\[\], added: string\[\]\)/);
  /* cafe is already on the explore rail, so coffee_tea must not re-fetch it. */
  const niche = rules.interestCategories(["coffee_tea"]).filter((c) => !rules.NON_ESSENTIAL_CATEGORIES.includes(c));
  assert.ok(!niche.includes("cafe"), "the rail already searches cafes");
  assert.ok(niche.includes("tea house"));
});

test("the live prompt tells the model what to tag, and what not to", () => {
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const flat = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8").replace(/\s+/g, " ");
  assert.ok(flat.includes("interest_places is WHAT THEY LIKE OR DO"));
  assert.ok(flat.includes('"I love sketching and painting" is ["art"]'));
  assert.ok(flat.includes("NEVER FROM THE QUESTION"),
    "a question that asks about music is not somebody saying they like music");
});

/* PM 2026-12-14: "AI MUST READ PROFILE AND DECIDE WHAT TO RECOMMEND FROM
   THE RESULTS RETURNED FROM API." The ranker is the AI call that does
   it - it is handed the person and the candidates the places API
   returned, and chooses the order. These pin that it is actually told
   who she is. */
test("the ranker is given the profile, and the candidates from the API", () => {
  const pw = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/picksWriter.ts"), "utf8");
  for (const told of [
    "Their personality", "What they are interested in", "What they have liked before",
    "What Ally has learned about them", "Who they moved with",
  ]) assert.ok(pw.includes(told), `the ranker must be told: ${told}`);
  assert.match(pw, /CANDIDATES, already filtered/, "and the API's own results");
  assert.match(pw, /The figures are what the places API returned/);
});

test("what she SAID she likes reaches the ranker, not only her home-town likes", () => {
  /* users.interests is filled from native_place_likes alone, so the
     ranker was told she liked "greenery" and never that she paints. */
  const store = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = store.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /interests: \[\.\.\.new Set\(\[\.\.\.currentUser\(\)\.interests, \.\.\.statedLikes\(\)\]\)\]/);
  assert.match(bare, /function statedLikes\(\)/);
  /* Her passion, a free evening and her weekends are all her own words. */
  for (const k of ["passion", "free_time", "weekends"])
    assert.ok(new RegExp(`"${k}"`).test(bare), `statedLikes must read ${k}`);
});
