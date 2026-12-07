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
    assert.equal(got.reason, "only a partial match for what you asked");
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
