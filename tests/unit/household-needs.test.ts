import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as rules from "../../src/frontend/lib/rules.ts";
import { toGoogleTypes } from "../../src/frontend/lib/integrations/places.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

/* PM 2026-12-14: "IF USER MOVED IN WITH PET SUCH AS DOG OR CAT OR BIRDS,
   THE CURATION RECOMMENDATION SHOULD INCLUDE PET RELATED STORES, CLINICS
   OR PLACES IF THEY EXIST WITHIN THE SELECTED AREA. SIMILARLY IF USER
   MOVED WITH GRAND PARENTS THEN CURATION RECOMMENDATION SHOULD INCLUDE
   SOMETHING RELEVANT FOR OLDER PEOPLE", and "EVEN IF THEY HAVE MOVED
   WITH KIDS, INCLUDE RECOMMENDATION RELEVANT FOR KIDS TOO."

   Who came with them changes what they need. The TAG is the model's,
   read from their own words; what each tag MEANS is fixed in code. */

test("the tag is a closed set, read by the model and not by a keyword rule", () => {
  const out = sanitizeExtracted({ household_needs: ["pet", "children"] } as never, {});
  assert.equal(out.household_needs, "pet | children");
  /* Nothing outside the set survives. */
  assert.equal(sanitizeExtracted({ household_needs: ["goldfish"] } as never, {}).household_needs, undefined);
  /* And no rule in the app reads moved_with to decide. */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  const bare = store.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/moved_with[^\n]*\/(pet|dog|cat)/i.test(bare),
    "a person's own words are the model's to read (PM 2026-12-04)");
});

test("a pet asks for a vet and somewhere to buy food", () => {
  const ess = rules.householdCategories(["pet"], rules.HOUSEHOLD_ESSENTIALS);
  assert.ok(ess.includes("vet") && ess.includes("pet store"), ess.join(", "));
});

test("older family asks for a physio beside the usual medical", () => {
  const ess = rules.householdCategories(["older_adults"], rules.HOUSEHOLD_ESSENTIALS);
  assert.ok(ess.includes("physio"), ess.join(", "));
});

test("children ask for things children do, not only a school", () => {
  const ess = rules.householdCategories(["children"], rules.HOUSEHOLD_ESSENTIALS);
  const exp = rules.householdCategories(["children"], rules.HOUSEHOLD_EXPLORE);
  assert.ok(ess.includes("school"));
  for (const c of ["playground", "kids outing", "toy store", "ice cream"])
    assert.ok(exp.includes(c), `children should get ${c}: ${exp.join(", ")}`);
});

test("every household category maps to a real Google type", () => {
  /* An unknown category is dropped before the call, so a typo here is a
     silent no-op; a type outside Google's table fails the WHOLE call.
     Each of these was checked against the live API before being added -
     assisted_living_facility, the obvious candidate, is rejected. */
  const all = [
    ...Object.values(rules.HOUSEHOLD_ESSENTIALS).flat(),
    ...Object.values(rules.HOUSEHOLD_EXPLORE).flat(),
  ];
  for (const c of all)
    assert.ok(toGoogleTypes([c]).length > 0, `"${c}" maps to no Google type`);
});

test("several tags combine without repeating a category", () => {
  const both = rules.householdCategories(["pet", "children"], rules.HOUSEHOLD_EXPLORE);
  assert.equal(new Set(both).size, both.length);
  assert.ok(both.includes("dog park") && both.includes("playground"));
});

test("no tag asks for nothing extra", () => {
  assert.deepEqual(rules.householdCategories([], rules.HOUSEHOLD_ESSENTIALS), []);
});

test("the household's own kinds get their own fetch, not a share of one call", () => {
  /* Measured against the live API: asked for nineteen kinds in one call,
     Google returns the twenty most prominent across all of them, and a
     vet never outranks a bus stand - so the pet types were being sent
     and nothing came back. */
  const store = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  assert.match(store, /includedTypes: householdCats/);
});

test("the live prompt tells the model what the tags mean", () => {
  const compose = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  const live = /onboarding-clarifier\.v\d+\.md/.exec(compose)![0];
  const prompt = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts", live), "utf8");
  assert.match(prompt, /household_needs/);
  /* The prompt is hard-wrapped, so a quoted sentence spans lines - the
     same flattening every other prompt pin in this repo uses. */
  const flat = prompt.replace(/\s+/g, " ");
  assert.ok(flat.includes('"my boyfriend and my dog" is ["pet"]'), "the worked example must survive");
  assert.ok(flat.includes('"my husband and kids" is ["children"]'));
});
