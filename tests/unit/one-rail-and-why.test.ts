import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as rules from "../../src/frontend/lib/rules.ts";

/* PM 2026-12-14, two instructions on one screenshot:

   "Same recommendation eg park name cant be part of Essentials, You
   might like to explore these and events. It can be part of only 1 of
   these 3. Categorise someying as esstential if it is the basic need of
   human - provided education, provides food, provides water, provides
   clothes, provides health, treatment, cure and physical/mental well
   being."

   and: "Rather than saying partial match, etc., which gives no value,
   we should mention the reason ... Make it short." */

test("essential is a basic human need, in the PM's own terms", () => {
  for (const [need, c] of [
    ["education", "school"], ["education", "college"],
    ["food and water", "grocery"], ["clothes", "clothing"],
    ["health", "pharmacy"], ["treatment", "clinic"], ["cure", "hospital"],
    ["treatment", "physio"], ["physical wellbeing", "gym"], ["mental wellbeing", "park"],
  ] as const)
    assert.ok(rules.ESSENTIAL_CATEGORIES.includes(c), `${need} needs ${c}`);
});

test("a salon and a bus stop are not basic needs", () => {
  for (const c of ["salon", "transport"])
    assert.ok(!rules.ESSENTIAL_CATEGORIES.includes(c), `${c} is a want, not a need`);
  assert.ok(rules.NON_ESSENTIAL_CATEGORIES.includes("salon"), "but a salon is still offered");
});

test("no kind is on two rails", () => {
  const both = rules.ESSENTIAL_CATEGORIES.filter((c) => rules.NON_ESSENTIAL_CATEGORIES.includes(c));
  assert.deepEqual(both, []);
});

test("a place shown on one rail is excluded from the next", () => {
  /* Category lists alone cannot hold the line: a park reaches
     Essentials as a basic need and the explore rail through somebody's
     taste (taste.defaultCategories always asks for one). So the rails
     exclude by PLACE, which is the thing seen twice. */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = store.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(bare, /const alreadyShown = new Set\(req\.excludePlaceIds \?\? \[\]\);/);
  assert.match(bare, /candidates = candidates\.filter\(\(c\) => !alreadyShown\.has\(c\.id\)\);/);
  assert.match(bare, /excludePlaceIds: taken,/);
  /* Events are not exempt - they match on the venue's name, the only
     thing an event shares with a pick. */
  assert.match(bare, /events\.filter\(\(e\) => !shown\.has/);
});

test("a rail READS what the one before it took - it never builds it", () => {
  /* Awaiting essentials() inside forYou() made one rail's failure the
     other's: every caller of forYou ran the essentials pipeline too,
     and sixteen tests that had never touched Essentials began failing
     inside it. */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const forYou = /export async function forYou\(\)[\s\S]*?\n}/.exec(store)![0];
  assert.ok(!/await essentials\(\)/.test(forYou), "reading a built list must not build one");
  assert.match(forYou, /db\(\)\.requests\.find\(\(r\) => r\.id === homeListId\("r-essentials"\)\)/);

  const page = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  const eAt = page.indexOf("essentials()");
  const fAt = page.indexOf("forYou()");
  assert.ok(eAt !== -1 && fAt !== -1 && eAt < fAt,
    "Home builds Essentials first, which is what makes the list there to read");
});

test("THE REASON: what she said comes first", () => {
  const why = (matched: string[], interestTags: string[] = [], householdTags: string[] = []) =>
    rules.whyRecommended({ matched, interestTags, householdTags });
  assert.equal(why(["art"], ["art"]), "you sketch and paint");
  assert.equal(why(["dance"], ["dance"]), "you dance");
  assert.equal(why(["yoga or meditation"], ["yoga_meditation"]), "you meditate");
  assert.equal(why(["cafe"], ["coffee_tea"]), "coffee and tea are your thing");
});

test("then who came with her", () => {
  assert.equal(rules.whyRecommended({ matched: ["vet"], interestTags: [], householdTags: ["pet"] }),
    "you moved with a pet");
  /* The PERSONAL reason wins over the generic one: "because you moved
     in with kids, that is why we are recommending school or college" -
     not "school matters when there are children with you", which is
     what someone with no children is told. */
  assert.equal(rules.whyRecommended({ matched: ["school"], interestTags: [], householdTags: ["children"] }),
    "you moved with children");
  assert.equal(rules.whyRecommended({ matched: ["school"], interestTags: [], householdTags: [] }),
    "school matters when there are children with you");
});

test("and the obvious ones explain themselves", () => {
  /* "User will not say that I love grocery store, but grocery store is
     important for survival." */
  const why = (c: string) => rules.whyRecommended({ matched: [c], interestTags: [], householdTags: [] });
  assert.equal(why("hospital"), "worth knowing before an emergency, not during one");
  assert.equal(why("grocery"), "food and water, close to home");
  assert.equal(why("clothing"), "somewhere to buy clothes");
  assert.equal(why("cafe"), "somewhere to sit with a coffee");
});

test("every reason is SHORT - this sits in a small card", () => {
  const all = [
    ...["art", "dance", "yoga_meditation", "coffee_tea", "reading"].map((t) =>
      rules.whyRecommended({ matched: rules.interestCategories([t]), interestTags: [t], householdTags: [] })),
    ...["pet", "children", "older_adults"].map((t) =>
      rules.whyRecommended({ matched: rules.householdCategories([t], rules.HOUSEHOLD_ESSENTIALS), interestTags: [], householdTags: [t] })),
    ...rules.ESSENTIAL_CATEGORIES.map((c) => rules.whyRecommended({ matched: [c], interestTags: [], householdTags: [] })),
  ].filter(Boolean) as string[];
  assert.ok(all.length > 10, "the table should be populated");
  for (const r of all) assert.ok(r.length <= 60, `too long for the card: "${r}"`);
});

test("the empty phrase only survives where nothing is known", () => {
  const conf = rules.computeConfidence({
    fitScore: 0.3, sourceCount: 1, unbacked: false,
    whyAsked: rules.whyRecommended({ matched: ["vet"], interestTags: [], householdTags: ["pet"] }),
  });
  /* CHANGED 2026-12-14: the two reasons are separate fields now, shown
     on their own lines - "{why it was recommended}" then "Ally
     Confidence: {level}" then "Reason: {why that level}". Running them
     into one sentence meant the first was read as the second. */
  assert.equal(conf.why, "you moved with a pet");
  assert.match(conf.reason, /Based on/, "the confidence line states its evidence");
});
