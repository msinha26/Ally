import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { notedLines } from "../../src/frontend/lib/clarify.ts";

/* PM instruction 2026-12-14, verbatim: "ESNURE THAT EVERYTHING THAT THE
   USER SAID IN 'TELL ME ABOUT YOURSELF' IS CORRECTLY SUMMARISED IN THE
   SCREEN ATTACHED."

   The report came with her seventeen answers and a screenshot of the
   "Ally noted" box. Nine answers were read back; six were pinned and
   never shown at all, and three of the nine were shown wrongly. This
   suite is her answers. */

const HERS = {
  moved_reason: "transfer",
  moved_with: "Husband and kids",
  native_place: "Goa",
  native_place_likes: "greenery",
  occupation: "Homemaker",
  languages: "Hindi | English | Punjabi | Urdu",
  marital_status: "Married",
  weekdays: "house cleaning, cooking, teaching kids",
  weekends: "shopping, eating out",
  free_time: "talking to parents, calling friends",
  food_veg: "Pani puri | Biryani | Chaat | Masala dosa",
  food_drink: "health drink person. I drink carrot juice, amla juice etc.",
  passion: "sketching, painting, stitching",
  absolute_nos: "people who are cunning",
  meeting_people: "Extrovert - but initially I come across as introvert",
  open_to_meet: "Yes, preferably women",
  hopes: "sort out everything and settle comfortably",
};

const lines = notedLines(HERS as never);
const all = lines.join(" \n");

test("every one of her seventeen answers is read back", () => {
  /* Each entry is the answer, and a word from it that MUST survive into
     the notice. Nothing here checks phrasing - only that the thing she
     said is somewhere in the box. */
  const mustAppear: Array<[string, RegExp]> = [
    ["moved_reason", /spouse|husband/i],
    ["moved_with", /husband and kids/i],
    ["native_place", /goa/i],
    ["native_place_likes", /greenery/i],
    ["occupation", /homemaker/i],
    ["languages", /hindi/i],
    ["marital_status", /married/i],
    ["weekdays", /cooking/i],
    ["weekends", /shopping/i],
    ["free_time", /parents/i],
    ["food_veg", /biryani/i],
    ["food_drink", /carrot juice/i],
    ["passion", /sketching/i],
    ["absolute_nos", /cunning/i],
    ["meeting_people", /extrovert/i],
    ["open_to_meet", /women/i],
    ["hopes", /settle comfortably/i],
  ];
  const missing = mustAppear.filter(([, re]) => !re.test(all)).map(([k]) => k);
  assert.deepEqual(missing, [], `answers she gave that the notice never shows: ${missing.join(", ")}`);
});

test("her own words are quoted, never poured into a sentence frame", () => {
  /* The defect in the screenshot: "To drink, you have health drink
     person. i drink carrot juice, amla juice etc." - her first-person
     sentence pushed through a second-person frame and lower-cased, so
     the notice read as broken English and un-capitalised her "I". */
  assert.ok(!/you have health drink/i.test(all), "the drink line must not frame her sentence as an object");
  assert.ok(!/\bi drink\b/.test(all), "her own \"I\" must never be lower-cased");
});

test("a reason says what she said, not a category name", () => {
  /* "You moved here because of a transfer." told her nothing: her words
     were "my husband got a job here". */
  assert.ok(!/because of a transfer/i.test(all), "the moved-reason line must not read back the internal code's old wording");
});

test("open to meet says who, not a line that could be anyone's", () => {
  assert.ok(/preferably women/i.test(all), "she said women, and the notice must keep that");
});

test("every property the schema declares is also required of the model", () => {
  /* A declared-but-not-required field is one the model may leave out
     entirely rather than send as null - which is how the twelve fields
     added 2026-12-11 went missing in exactly the way the original 16
     did. */
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/api/clarify/route.ts"), "utf8");
  const body = src.slice(src.indexOf("properties: {"));
  const required = new Set([...(/required: \[([\s\S]*?)\]/.exec(body)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  const declared = [...body.matchAll(/^ {8}([a-z_]+): \{$/gm)].map((m) => m[1]);
  const notRequired = declared.filter((d) => !required.has(d));
  assert.deepEqual(notRequired, [], `declared but not required, so the model may omit them: ${notRequired.join(", ")}`);
});

test("\"Not sure yet\" is the first option in the areas dropdown", () => {
  /* PM 2026-12-14: "Keep not decided yet as the 1st value in the
     multiselect dropdown to be shown to the user." */
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  const bare = page.replace(/\/\*[\s\S]*?\*\//g, "");
  const notSure = bare.indexOf('<option value="Not sure yet">');
  const areas = bare.indexOf("{(runtimeAreas ?? []).map((o) => (");
  assert.ok(notSure > 0 && areas > 0, "both the escape hatch and the area list must render");
  assert.ok(notSure < areas, "\"Not sure yet\" must come before the city's own areas, not after them");
  assert.ok(bare.includes('["Not sure yet", ...runtimeAreas!]'), "the options array must lead with it too");
});

/* PM 2026-12-14, on "Where did you move from?": "the dropdown must
   indicate state and uniion terrority just the way it displayed in the
   dropdown in settle-in screen (the earlier displayed screen)".

   Chandigarh was listed flat among the states here - the same defect
   reported on the settle-in screen two days earlier and fixed only
   there. Both controls are pinned together now so one cannot be fixed
   without the other. */
test("both state dropdowns group states and union territories alike", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  const bare = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const groups = [...bare.matchAll(/<optgroup label="(States|Union territories)">/g)].map((m) => m[1]);
  assert.equal(groups.filter((g) => g === "States").length, 2, "both dropdowns need a States group");
  assert.equal(groups.filter((g) => g === "Union territories").length, 2, "both need a Union territories group");
  assert.ok(!/>Select a state</.test(bare), "no control may call the list states alone");
});

test("the moved-from split keeps every entry and misplaces none", async () => {
  const m = await import("../../src/frontend/lib/onboarding.ts");
  const { MOVE_FROM_STATES: all, MOVE_FROM_STATES_ONLY: st, MOVE_FROM_UNION_TERRITORIES: ut } = m;
  assert.equal(st.length + ut.length, all.length, "the split must be lossless");
  assert.equal(new Set([...st, ...ut]).size, all.length, "no entry in both groups");
  /* The one the PM actually reported. */
  assert.ok(ut.includes("Chandigarh"), "Chandigarh is a union territory");
  assert.ok(!st.includes("Chandigarh"), "and must not also be offered as a state");
  for (const u of ["Delhi", "Puducherry", "Ladakh", "Lakshadweep"])
    assert.ok(ut.includes(u), `${u} is a union territory`);
  for (const s of ["Bihar", "Kerala", "Punjab"])
    assert.ok(st.includes(s), `${s} is a state`);
});

test("the city dropdown appears only after a state or UT is picked", () => {
  /* PM 2026-12-14: "SHOW CITY DROPDOWN ONLY AFTER STATE OR UT IS
     SELECTED" - it rendered disabled and empty from the start, which
     reads as a broken control rather than one that is not ready. */
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/onboarding/page.tsx"), "utf8");
  const bare = page.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(/\{placeStateOf\(current\) && \(\s*<select/.test(bare),
    "the moved-from city field must be withheld until a state is chosen");
  assert.ok(!/disabled=\{!placeStateOf\(current\)\}/.test(bare),
    "a disabled-but-visible city field is what this replaced");
  /* Both screens behave alike: settle-in already gated its city field. */
  assert.ok(/\{activeState && \(/.test(bare), "the settle-in screen keeps its own gate");
});
