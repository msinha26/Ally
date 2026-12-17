import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeSummaries } from "../../src/frontend/lib/summarize.ts";
import { buildPublic } from "../../src/frontend/lib/profileText.ts";

/* PM report 2026-12-14: "compare both profile and summary and ensure
   that there are no inconsistencies. e.g. pizza missing from summary".

   Her profile said "you enjoy pani puri, biryani, chhat, pizza and
   masala dosa"; her summary said "I enjoy pani puri, biryani and masala
   dosa". The same summary said "sketching and painting" for sketching,
   painting AND stitching.

   A summary is shorter than a profile and may leave a topic out
   entirely. What it may not do is name three of five and join them with
   "and", which reads as the whole list - the person is told Ally heard
   something narrower than what they said. */

const HERS = {
  name: "Billi Bacchi",
  city: "Gangtok",
  food_veg: "Pani puri | Biryani | Chaat | Pizza | Masala dosa",
  passion: "sketching, painting, stitching",
  languages: "Hindi | English | Bengali | Punjabi",
  meeting_people: "Social and outgoing - crowds give me energy | Quietly curious",
};

const pub = (s: string) => ({ summary_private: "You are Billi Bacchi.", summary_public: s });

test("THE REPORT: a summary that drops pizza is refused", () => {
  const dropped = pub("I am Billi Bacchi. I enjoy pani puri, biryani and masala dosa.");
  assert.equal(sanitizeSummaries(dropped, HERS), null, "three of five foods is not the list");
});

test("a summary that drops stitching is refused too", () => {
  const dropped = pub("I am Billi Bacchi. I love sketching and painting.");
  assert.equal(sanitizeSummaries(dropped, HERS), null);
});

test("the check covers every stored list, not only food", () => {
  for (const [what, text] of [
    ["languages", "I speak Hindi and English."],
    ["personality", "I'd say I'm social and outgoing."],
  ] as const)
    assert.equal(sanitizeSummaries(pub(`I am Billi Bacchi. ${text}`), HERS), null,
      `a partial ${what} list must be refused`);
});

test("naming a list IN FULL is accepted", () => {
  const full = pub(
    "I am Billi Bacchi. I enjoy pani puri, biryani, chaat, pizza and masala dosa.",
  );
  assert.ok(sanitizeSummaries(full, HERS), "the whole list is exactly what was asked for");
});

test("leaving a topic out entirely is accepted - a summary is shorter", () => {
  const silent = pub("I am Billi Bacchi, new to Gangtok, and I hope to settle in.");
  assert.ok(sanitizeSummaries(silent, HERS), "mentioning no list at all is not an inconsistency");
});

test("the private summary is held to the same rule", () => {
  /* FOOD is the exception, and deliberately: the private text has 4000
     characters to spare, so a food gap is completed by Ally's own food
     line rather than thrown away (PM 2026-12-04). Every other list is a
     refusal there, as all of them are in the public text. */
  const partialPassion = {
    summary_private: "You love sketching and painting.",
    summary_public: "I am Billi Bacchi.",
  };
  assert.equal(sanitizeSummaries(partialPassion, HERS), null);

  const partialFood = {
    summary_private: "You enjoy pani puri, biryani and masala dosa.",
    summary_public: "I am Billi Bacchi.",
  };
  const repaired = sanitizeSummaries(partialFood, HERS);
  assert.ok(repaired, "a food gap in the private text is completed, not refused");
  for (const missing of ["pizza", "chaat"])
    assert.ok(repaired!.summaryPrivate.toLowerCase().includes(missing),
      `${missing} must be added back by Ally's own food line`);
});

test("the deterministic summary names every personality pick, not the first two", () => {
  /* The same defect the PM reported for food on 2026-12-04, left behind
     on the personality line: slice(0, 2). */
  const out = buildPublic({
    name: "Billi Bacchi", city: "Gangtok", is_new: "Yes, I'm new here",
    meeting_people: "Social and outgoing | Quietly curious | Happy in a crowd",
  });
  for (const pick of ["social and outgoing", "quietly curious", "happy in a crowd"])
    assert.ok(out.toLowerCase().includes(pick), `"${pick}" must survive into the public summary`);
});
