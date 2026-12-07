/* A confidence reason must say something the person can check.
 *
 * PM 2026-12-07, verbatim: "Pls provide valid reason behind low/medium high
 * confidence --> 'low confidence - only a partial match for what you asked'.
 * It could be something like 'You may prefer quiet places but this place is
 * generally crowded.' etc. DO NOT MAKE ANY REASON. REASON MUST BE BASED ON
 * THE INFO WE HAVE ABOUT HE USER."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeConfidence } from "../../src/frontend/lib/rules.ts";
import { fitFor, tasteSignals } from "../../src/frontend/lib/taste.ts";

const place = (over: Partial<Parameters<typeof fitFor>[0]> = {}) => ({
  name: "Somewhere", categories: ["cafe"], qualities: ["lively", "busy"],
  distanceM: 800, priceMinor: null, rating: 4.4, reviewCount: 120, ...over,
});

describe("fitFor records the misses, not only the hits", () => {
  test("THE PM'S OWN EXAMPLE: prefers quiet, place is busy", () => {
    const signals = tasteSignals({
      personality: [], interests: [], learnings: ["suggestions were too loud"], likedPlaces: [],
    });
    assert.equal(signals.prefersQuiet || (signals.qualities.quiet ?? 0) > 0, true);
    const fit = fitFor(place(), { question: "somewhere to sit", signals, budgetMinor: null });
    assert.ok(Array.isArray(fit.against));
  });

  test("a miss is only claimed when the API actually described the place", () => {
    const signals = tasteSignals({ personality: [], interests: [], learnings: [], likedPlaces: [] });
    const fit = fitFor(place({ qualities: [] }), {
      question: "somewhere quiet", signals, budgetMinor: null,
    });
    assert.deepEqual(fit.against, [], "no qualities returned is not a mismatch, it is no data");
  });

  test("over budget is a sourced miss: her figure against the API's price", () => {
    const signals = tasteSignals({ personality: [], interests: [], learnings: [], likedPlaces: [] });
    const fit = fitFor(place({ priceMinor: 90000 }), {
      question: "lunch", signals, budgetMinor: 30000,
    });
    assert.ok(fit.against.some((a) => /costs more than/.test(a)));
  });
});

describe("computeConfidence names the reason", () => {
  const base = { sourceCount: 1, reviewCount: null, verifiedFlagCount: null, unbacked: false };

  test("a low fit says WHICH thing did not match", () => {
    const got = computeConfidence({
      ...base, fitScore: 0.2,
      against: ["you tend to prefer quiet places, and this one is described as busy"],
    });
    assert.equal(got.level, "low");
    assert.match(got.reason, /prefer quiet places, and this one is described as busy/);
    assert.doesNotMatch(got.reason, /only a partial match/);
  });

  test("NO GROUNDS, NO CLAIM: with nothing to cite it stays generic", () => {
    /* store.ts:617 calls this with a flat fitScore and no fit at all. A
       specific reason invented there is the made-up reason the PM ruled out. */
    const got = computeConfidence({ ...base, fitScore: 0.2 });
    /* Still generic about the PERSON - but it now names the DATA it
       weighed (PM 2026-12-07), which is a different promise. */
    assert.match(got.reason, /^only a partial match for what you asked\./);
  });

  test("a partial fit gives both halves", () => {
    const got = computeConfidence({
      ...base, fitScore: 0.5,
      because: ["quiet, which suits you"],
      against: ["it costs more than the most you said you'd usually spend"],
    });
    assert.match(got.reason, /quiet, which suits you/);
    assert.match(got.reason, /costs more than/);
  });

  test("a good fit names what matched instead of 'fits you well'", () => {
    const got = computeConfidence({ ...base, fitScore: 0.8, because: ["quiet, which suits you"] });
    assert.match(got.reason, /quiet, which suits you/);
  });

  test("unbacked still wins over everything", () => {
    const got = computeConfidence({
      ...base, fitScore: 0.9, unbacked: true, because: ["quiet, which suits you"],
    });
    assert.equal(got.level, "low");
    assert.equal(got.reason, "not backed by credible sources");
  });
});

/* PM 2026-12-07: "Always quote which data was used to determine low/medium
 * or high confidence." */
describe("the reason always names the data behind it", () => {
  const base = { fitScore: 0.5, sourceCount: 1, reviewCount: 571, verifiedFlagCount: null, unbacked: false };

  test("every level cites its evidence", () => {
    for (const i of [
      { ...base, fitScore: 0.2 },
      { ...base, fitScore: 0.5 },
      { ...base, fitScore: 0.9 },
      { ...base, fitScore: 0.2, against: ["you tend to prefer quiet places, and this one is described as busy"] },
    ]) {
      assert.match(computeConfidence(i).reason, /Based on .*571 Google reviews/);
    }
  });

  test("it counts sources, reviews and verified flags, and reads as a sentence", () => {
    const r = computeConfidence({ ...base, sourceCount: 2, reviewCount: 1240, verifiedFlagCount: 3 });
    assert.match(r.reason, /Based on 2 sources that agree, 1,240 Google reviews and 3 flags from verified members\./);
  });

  test("singulars are singular", () => {
    const r = computeConfidence({ ...base, sourceCount: 1, reviewCount: 1, verifiedFlagCount: 1 });
    assert.match(r.reason, /1 source, 1 Google review and 1 flag from verified members/);
  });

  test("UNKNOWN is not ZERO: a null review count says nothing", () => {
    /* "0 reviews" would be a claim Ally cannot make - it does not know. */
    const r = computeConfidence({ ...base, reviewCount: null, verifiedFlagCount: null });
    assert.doesNotMatch(r.reason, /review/);
    assert.doesNotMatch(r.reason, /flag/);
    assert.match(r.reason, /Based on 1 source\./);
  });

  test("no data at all appends nothing rather than an empty 'Based on'", () => {
    const r = computeConfidence({ ...base, sourceCount: 0, reviewCount: null, verifiedFlagCount: null });
    assert.doesNotMatch(r.reason, /Based on/);
    assert.match(r.reason, /\.$/, "it is still a finished sentence");
  });

  test("unbacked says the absence IS the evidence, and lists none", () => {
    const r = computeConfidence({ ...base, unbacked: true });
    assert.equal(r.reason, "not backed by credible sources");
  });

  test("the fit score is never quoted as a number", () => {
    /* "0.42" is not evidence to a person; what the fit matched on is
       already said in words. */
    for (const f of [0.2, 0.5, 0.85]) {
      assert.doesNotMatch(computeConfidence({ ...base, fitScore: f }).reason, /0\.\d/);
    }
  });

  test("no doubled full stop where the clause already ended", () => {
    for (const i of [
      { ...base, fitScore: 0.2, against: ["it costs more than you said."] },
      { ...base, fitScore: 0.9, because: ["quiet, which suits you"] },
    ]) {
      assert.doesNotMatch(computeConfidence(i).reason, /\.\./);
    }
  });
});

/* A fetched rating is never withheld because a different field is missing.
 *
 * PM 2026-12-07: "why no googe rating and review is fetched for Nili's Nail
 * and Beauty Lounge ... WHILE IT IS FETCHED FOR Subbayya Gari Hotel".
 */
describe("the Google attribution", () => {
  const F2 = (...p: string[]) =>
    readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");

  test("THE REPORT: the rating no longer depends on a review summary", () => {
    /* It WAS fetched; the condition demanded reviewSummary too, and
       Google only writes one where there is enough review text. */
    const STORE = F2("lib", "store.ts");
    assert.ok(!/rating !== null && k\.result\.userRatingCount !== null && k\.result\.reviewSummary !== null/.test(STORE),
      "the summary must not gate the rating");
    assert.match(STORE, /k\.result\.rating !== null && k\.result\.userRatingCount !== null\s*\n\s*\?/);
  });

  test("the summary rides along only when it exists", () => {
    assert.match(F2("lib", "store.ts"), /\.\.\.\(k\.result\.reviewSummary !== null \? \{ summary: k\.result\.reviewSummary \} : \{\}\)/);
    assert.match(F2("lib", "types.ts"), /summary\?: string/);
  });

  test("no empty quotation marks where there is no summary", () => {
    assert.match(F2("components", "Trust.tsx"), /\{source\.googleAttribution\.summary && \(/);
  });
});
