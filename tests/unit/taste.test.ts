/* Curation signals: personality, likes and what Ally has learned.
 *
 * Run: node --test tests/unit/taste.test.ts
 *
 * These are RANKING signals, never filters. The only hard filters are the
 * person's absolute nos (R-13) and practical fit - a signal may reorder a
 * list, it may never remove something from it.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { defaultCategories, fitFor, tasteSignals } from "../../src/frontend/lib/taste.ts";
import type { Profile } from "../../src/frontend/lib/types.ts";

const personality = (over: Partial<Profile["personality"]> = {}): Profile["personality"] => ({
  initiative: "medium", socialEnergy: "ambivert", pace: "steady", ...over,
});

const base = {
  personality: personality(),
  interests: [] as string[],
  learnings: [] as string[],
  likedPlaces: [] as Array<{ name: string; categories: string[]; qualities: string[] }>,
};

const place = (over: Partial<{ name: string; categories: string[]; qualities: string[]; distanceM: number; priceMinor: number | null; rating: number | null; reviewCount: number | null }> = {}) => ({
  name: "Somewhere", categories: ["cafe"], qualities: [] as string[],
  distanceM: 1200, priceMinor: 20000, rating: 4.2, reviewCount: 500, ...over,
});

describe("personality becomes a ranking signal, and says so", () => {
  test("an introvert is nudged towards quiet, an extrovert towards lively", () => {
    const quiet = tasteSignals({ ...base, personality: personality({ socialEnergy: "introvert" }) });
    assert.equal(quiet.prefersQuiet, true);
    assert.equal(quiet.prefersLively, false);

    const loud = tasteSignals({ ...base, personality: personality({ socialEnergy: "extrovert" }) });
    assert.equal(loud.prefersLively, true);
    assert.equal(loud.prefersQuiet, false);
  });

  test("an ambivert is nudged neither way", () => {
    const s = tasteSignals(base);
    assert.equal(s.prefersQuiet, false);
    assert.equal(s.prefersLively, false);
  });

  test("a slow pace prefers what is close; a fast one does not mind the distance", () => {
    assert.equal(tasteSignals({ ...base, personality: personality({ pace: "slow" }) }).prefersClose, true);
    assert.equal(tasteSignals({ ...base, personality: personality({ pace: "fast" }) }).prefersClose, false);
  });

  test("low initiative prefers somewhere well known for a first visit", () => {
    assert.equal(tasteSignals({ ...base, personality: personality({ initiative: "low" }) }).prefersWellKnown, true);
    assert.equal(tasteSignals({ ...base, personality: personality({ initiative: "high" }) }).prefersWellKnown, false);
  });

  test("every signal carries a line saying why, in the person's terms", () => {
    const s = tasteSignals({ ...base, personality: personality({ socialEnergy: "introvert", pace: "slow" }) });
    assert.ok(s.because.length >= 2);
    for (const line of s.because) assert.ok(line.trim().length > 0);
  });
});

describe("likes become a ranking signal", () => {
  test("a liked place lifts its qualities and its categories", () => {
    const s = tasteSignals({
      ...base,
      likedPlaces: [{ name: "Third Wave", categories: ["cafe"], qualities: ["quiet", "outdoor"] }],
    });
    assert.ok((s.qualities.quiet ?? 0) > 0);
    assert.ok((s.qualities.outdoor ?? 0) > 0);
    assert.ok((s.categories.cafe ?? 0) > 0);
  });

  test("two likes of the same quality weigh more than one", () => {
    const one = tasteSignals({ ...base, likedPlaces: [{ name: "A", categories: [], qualities: ["quiet"] }] });
    const two = tasteSignals({
      ...base,
      likedPlaces: [
        { name: "A", categories: [], qualities: ["quiet"] },
        { name: "B", categories: [], qualities: ["quiet"] },
      ],
    });
    assert.ok((two.qualities.quiet ?? 0) > (one.qualities.quiet ?? 0));
  });

  test("a weight never runs away however many times it is liked", () => {
    const many = tasteSignals({
      ...base,
      likedPlaces: Array.from({ length: 50 }, (_, i) => ({ name: `P${i}`, categories: ["cafe"], qualities: ["quiet"] })),
    });
    assert.ok((many.qualities.quiet ?? 0) <= 1);
    assert.ok((many.categories.cafe ?? 0) <= 1);
  });

  test("the likes are named, so the person can see what Ally is going on", () => {
    const s = tasteSignals({
      ...base,
      likedPlaces: [{ name: "Third Wave", categories: ["cafe"], qualities: ["quiet"] }],
    });
    assert.ok(s.because.some((l) => l.includes("Third Wave")));
  });
});

describe("a learned line is read, not only stored", () => {
  test("\"finds places too far away\" pulls the radius in", () => {
    const s = tasteSignals({ ...base, learnings: ["Finds places too far away"] });
    assert.equal(s.prefersClose, true);
  });
  test("a learned quiet preference counts like a liked one", () => {
    const s = tasteSignals({ ...base, learnings: ["Likes quiet places"] });
    assert.ok((s.qualities.quiet ?? 0) > 0);
  });
});

describe("fit is a score with its reasons attached", () => {
  const signals = tasteSignals({
    ...base,
    personality: personality({ socialEnergy: "introvert", pace: "slow" }),
    likedPlaces: [{ name: "Third Wave", categories: ["cafe"], qualities: ["quiet"] }],
  });

  test("a place matching the signals outranks one that does not", () => {
    const good = fitFor(place({ qualities: ["quiet", "calm"] }), { question: "somewhere to sit", signals, budgetMinor: null });
    const poor = fitFor(place({ qualities: ["lively", "loud"] }), { question: "somewhere to sit", signals, budgetMinor: null });
    assert.ok(good.score > poor.score);
  });

  test("the score stays inside 0 and 1 whatever is thrown at it", () => {
    const over = fitFor(
      place({ qualities: ["quiet", "calm", "outdoor", "early"], distanceM: 10, rating: 5, reviewCount: 9000 }),
      { question: "quiet outdoor early calm", signals, budgetMinor: 100000 },
    );
    assert.ok(over.score >= 0 && over.score <= 1);
  });

  test("every lift is explained, and nothing is explained that did not apply", () => {
    const f = fitFor(place({ qualities: ["quiet"] }), { question: "somewhere to sit", signals, budgetMinor: null });
    assert.ok(f.because.length > 0);
    assert.ok(!f.because.some((b) => /lively/i.test(b)));
  });

  test("a signal never zeroes a place out: it reorders, it does not filter (R-13)", () => {
    const mismatch = fitFor(place({ qualities: ["lively", "loud"], distanceM: 18000, rating: 2.1 }), {
      question: "somewhere to sit", signals, budgetMinor: null,
    });
    assert.ok(mismatch.score > 0);
  });

  test("what the person asked for outweighs what Ally inferred about them", () => {
    const askedFor = fitFor(place({ qualities: ["lively"] }), { question: "somewhere lively", signals, budgetMinor: null });
    const inferred = fitFor(place({ qualities: ["quiet"] }), { question: "somewhere lively", signals, budgetMinor: null });
    assert.ok(askedFor.score > inferred.score);
  });
});

describe("with no category asked for, the person decides which kinds to look at", () => {
  const sig = (over: Partial<Profile["personality"]>) =>
    tasteSignals({ ...base, personality: personality(over) });

  test("everyone gets the everyday kinds", () => {
    for (const p of ["introvert", "ambivert", "extrovert"] as const) {
      const cats = defaultCategories(sig({ socialEnergy: p }));
      assert.ok(cats.includes("cafe"));
      assert.ok(cats.includes("park"));
    }
  });

  test("an introvert is also shown the quiet kinds", () => {
    const cats = defaultCategories(sig({ socialEnergy: "introvert" }));
    assert.ok(cats.includes("library"));
    assert.ok(cats.includes("bookshop"));
  });

  test("an extrovert is also shown the sociable kinds", () => {
    const cats = defaultCategories(sig({ socialEnergy: "extrovert" }));
    assert.ok(cats.includes("restaurant"));
  });

  test("a category the person has liked is always looked at", () => {
    const s = tasteSignals({ ...base, likedPlaces: [{ name: "Empire", categories: ["restaurant"], qualities: [] }] });
    assert.ok(defaultCategories(s).includes("restaurant"));
  });

  test("the set is never empty, whoever the person is", () => {
    assert.ok(defaultCategories(sig({})).length > 0);
  });
});

describe("a reason names the signal it actually came from", () => {
  test("a weight from a LIKE says so", () => {
    const s = tasteSignals({
      ...base,
      likedPlaces: [{ name: "Third Wave", categories: ["cafe"], qualities: ["quiet"] }],
    });
    const f = fitFor(
      { name: "X", categories: ["cafe"], qualities: ["quiet"], distanceM: 900, priceMinor: null, rating: 4.4, reviewCount: 300 },
      { question: "somewhere to sit", signals: s, budgetMinor: null },
    );
    assert.ok(f.because.some((b) => /liked before/.test(b)));
  });

  test("a weight from a LEARNED LINE does not claim you liked anything", () => {
    const s = tasteSignals({ ...base, learnings: ["Finds places too loud"] });
    const f = fitFor(
      { name: "X", categories: ["cafe"], qualities: ["quiet"], distanceM: 900, priceMinor: null, rating: 4.4, reviewCount: 300 },
      { question: "somewhere to sit", signals: s, budgetMinor: null },
    );
    assert.ok(!f.because.some((b) => /liked before/.test(b)), `claimed a like: ${JSON.stringify(f.because)}`);
    /* PM request 2026-12-03: the meta-commentary is gone - the reason is
       named from the person's side, and never mentions Ally's bookkeeping. */
    /* PM 2026-12-17: the generic "your preferences" line is gone from every
       recommendation - only a real like signal may be named. */
    assert.ok(!f.because.some((b) => /your preferences/i.test(b)), `still says "your preferences": ${JSON.stringify(f.because)}`);
    assert.ok(!f.because.some((b) => /told Ally/i.test(b)), `still says "told Ally": ${JSON.stringify(f.because)}`);
  });

  test("with neither, nothing of the sort is claimed", () => {
    const s = tasteSignals(base);
    const f = fitFor(
      { name: "X", categories: ["cafe"], qualities: ["quiet"], distanceM: 900, priceMinor: null, rating: 4.4, reviewCount: 300 },
      { question: "somewhere to sit", signals: s, budgetMinor: null },
    );
    assert.ok(!f.because.some((b) => /liked before|your preferences|told Ally/.test(b)));
  });
});

describe("a nearby rail means nearby (found with live Google data)", () => {
  /* Live Google returns a far larger pool than the seed ever did, and a
     quiet place 17 km away was outranking a quiet place 2 km away. A
     67-minute journey is not "near me", whatever else is right about it. */

  const sig = tasteSignals(base);
  const at = (distanceM: number, qualities: string[] = ["quiet"]) => ({
    name: "P", categories: ["cafe"], qualities, distanceM,
    priceMinor: null, rating: 4.5, reviewCount: 2000,
  });

  test("a near place outranks a far one of the same character", () => {
    const near = fitFor(at(1200), { question: "somewhere to sit", signals: sig, budgetMinor: null });
    const far = fitFor(at(17000), { question: "somewhere to sit", signals: sig, budgetMinor: null });
    assert.ok(near.score > far.score, `near ${near.score} vs far ${far.score}`);
  });

  test("character cannot buy back a very long journey", () => {
    const perfectButFar = fitFor(at(17000, ["quiet", "calm", "outdoor", "good coffee"]), {
      question: "quiet outdoor coffee", signals: sig, budgetMinor: null,
    });
    const plainButNear = fitFor(at(900, []), { question: "quiet outdoor coffee", signals: sig, budgetMinor: null });
    assert.ok(plainButNear.score > perfectButFar.score,
      `near-plain ${plainButNear.score} must beat far-perfect ${perfectButFar.score}`);
  });

  test("the penalty grows with distance rather than switching on at a line", () => {
    const d = [1000, 4000, 9000, 16000].map((m) => fitFor(at(m), { question: "x", signals: sig, budgetMinor: null }).score);
    for (let i = 1; i < d.length; i++) assert.ok(d[i] < d[i - 1], `${d}`);
  });

  test("a far place is still offered, just last (R-13)", () => {
    assert.ok(fitFor(at(19000), { question: "x", signals: sig, budgetMinor: null }).score > 0);
  });
});
