/* PM report 2026-12-10, verbatim and in capitals: "ENSURE THAT THERE IS NO
   DUPLICATION IN THE PROFILE OR SUMMARY". The profile she was shown said
   every fact twice - once as a clean structured line ("You're married.",
   "You're a homemaker.") and again inside a re-voiced dump of the whole
   Tell Me About Yourself answer, which also carried the things a person
   says out loud and never writes ("Okay.", "Can you let you know?").

   Two halves, because two writers produce this text. In production the
   model writes it, so profile-writer.v4 carries the rule. Without a key
   the deterministic composition runs, so fillRevoiced() does the same job
   lexically: the structured answers are the record, and only what they do
   not already say survives from the spoken text. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildParagraphs, fillRevoiced } from "../../src/frontend/lib/profileText.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const SLOT = "[[revoiced]]";

describe("the spoken answer never repeats what the structured lines say", () => {
  test("a sentence the structured lines already cover is dropped", () => {
    const out = fillRevoiced(
      [["You're married.", "You're a homemaker."], [SLOT]],
      SLOT,
      "You're married. You're a homemaker. You once built a rooftop telescope.");
    const flat = out.flat().join(" ");
    assert.equal((flat.match(/married/g) ?? []).length, 1, "married is said once");
    assert.equal((flat.match(/homemaker/g) ?? []).length, 1, "homemaker is said once");
    assert.ok(flat.includes("telescope"), "what nothing else covered survives");
  });

  test("spoken filler never reaches the profile", () => {
    const out = fillRevoiced([[SLOT]], SLOT, "Okay. Yeah. You like stitching clothes.");
    const kept = out.flat();
    assert.ok(!kept.some((l) => /^(Okay|Yeah)\.$/.test(l)), "no bare filler line");
    assert.ok(kept.some((l) => /stitching/.test(l)), "the real answer stays");
  });

  test("with no structured lines at all, their own words are the whole profile", () => {
    const out = fillRevoiced([[SLOT]], SLOT,
      "You moved for your husband job. You like knitting.");
    assert.equal(out.flat().length, 2, "nothing is dropped when nothing else said it");
  });

  test("the placeholder never survives into the profile", () => {
    for (const p of buildParagraphs({ name: "Tanu", about_you: "You like books." } as never))
      assert.ok(!p.includes(SLOT), "the slot marker must never reach a screen");
    assert.deepEqual(fillRevoiced([[SLOT]], SLOT, "").flat(), [],
      "an empty answer leaves no empty line behind");
  });

  test("the real report: a fact stated both ways appears once", () => {
    const profile = buildParagraphs({
      name: "Tanu M", city: "Kohima", marital_status: "Married",
      occupation: "Homemaker", native_place: "Kollam, Kerala",
      about_you: "You're married. You're a homemaker. Okay. "
        + "Your native place is Kollam, Kerala. You like crochet work.",
    } as never).join("\n");
    assert.equal((profile.match(/homemaker/gi) ?? []).length, 1);
    assert.equal((profile.match(/married/gi) ?? []).length, 1);
    assert.equal((profile.match(/Kollam/g) ?? []).length, 1);
    assert.ok(/crochet/.test(profile), "the one thing only she said is kept");
  });
});

describe("the live writer carries the same rule", () => {
  test("v4 is live and states it, and v3 stays unedited", () => {
    const compose = readFileSync(join(F, "lib/prompts/compose.ts"), "utf8");
    assert.ok(compose.includes('"profile-writer.v6.md"'), "v6 is the live prompt");
    const v5 = readFileSync(join(F, "lib/prompts/profile-writer.v6.md"), "utf8");
    assert.ok(v5.includes("ENSURE THAT THERE IS NO DUPLICATION"),
      "the PM instruction is quoted verbatim in the prompt");
    assert.ok(/restatement in different words/.test(v5),
      "a paraphrase is one fact too - the half the lexical pass cannot catch");
    assert.ok(/GUIDED FORMAT/.test(v5) && /never copy them/i.test(v5),
      "v5 teaches the numbered-starter format, from the 2026-12-15 report");
    const v4 = readFileSync(join(F, "lib/prompts/profile-writer.v4.md"), "utf8");
    assert.ok(!/GUIDED FORMAT/.test(v4),
      "an older version is never edited, only superseded");
  });
});
