/* PM report 2026-12-20: the city dropdown for Puducherry offered
 
     Karaikal · Mahe · Ozhukarai · Pondicherry · Puducherry · Yanam
 
   Pondicherry and Puducherry are ONE city - the second is the first,
   renamed in 2006 - and both were listed, so the person is asked to pick
   between two spellings of where they live.
 
   The dedupe key was `stateNameKey`: lowercase and collapse whitespace.
   That catches "Howrah" against "howrah " and nothing else. Two faults
   slipped through it, and a scan of all 5,129 baseline rows found both,
   five pairs in total:
 
     a RENAME         Pondicherry / Puducherry
     SPACING          Rae Bareli / Raebareli, Bihar Sharif / Biharsharif,
                      Ramkrishna Nagar / Ramkrishnanagar
     PUNCTUATION      Palari / Palari.
 
   So the key ignores everything that is not a letter or a digit, and a
   small alias table carries the renames - which matters beyond the
   baseline, because the live sources return either spelling. */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cityNameKey, mergeStateCities } from "../../src/frontend/lib/stateCities.ts";

const live = (...names: string[]) => names.map((name) => ({ name, lat: null, lng: null, population: null }));

describe("one city is offered once", () => {
  test("THE REPORTED CASE: Pondicherry and Puducherry are the same place", () => {
    const out = mergeStateCities("Puducherry", live("Karaikal", "Mahe", "Ozhukarai", "Pondicherry", "Puducherry", "Yanam"));
    assert.equal(out.filter((c) => /pondicherry|puducherry/i.test(c)).length, 1,
      `offered twice: ${out.join(", ")}`);
    assert.ok(out.includes("Puducherry"), "and it is the current name that survives");
    assert.ok(!out.includes("Pondicherry"));
  });

  test("the other four the baseline carried", () => {
    for (const [a, b, keep] of [
      ["Rae Bareli", "Raebareli", "Rae Bareli"],
      ["Bihar Sharif", "Biharsharif", "Bihar Sharif"],
      ["Ramkrishna Nagar", "Ramkrishnanagar", "Ramkrishna Nagar"],
      ["Palari", "Palari.", "Palari"],
    ] as const) {
      /* Bihar's own registry city (Patna) leads every list - what is
         under test is the PAIR, so only the pair is read back. */
      const mine = (names: string[]) =>
        mergeStateCities("Bihar", live(...names)).filter((c) => cityNameKey(c) === cityNameKey(a));
      assert.deepEqual(mine([a, b]), [keep], `"${a}" and "${b}" are one city, properly spelled`);
      /* And the other way round, so order cannot decide it. */
      assert.deepEqual(mine([b, a]), [keep], "whichever spelling arrived first");
    }
  });

  test("the whole reported list, in order, with nothing else lost", () => {
    assert.deepEqual(
      mergeStateCities("Puducherry", live("Karaikal", "Mahe", "Ozhukarai", "Pondicherry", "Puducherry", "Yanam")),
      ["Karaikal", "Mahe", "Ozhukarai", "Puducherry", "Yanam"],
      "five cities, in the baseline's own order, the rename's slot carrying\n       the current name - nothing dropped, nothing moved",
    );
  });
});

describe("the key", () => {
  test("ignores case, spacing and punctuation", () => {
    assert.equal(cityNameKey("Rae Bareli"), cityNameKey("raebareli"));
    assert.equal(cityNameKey("Palari."), cityNameKey("Palari"));
    assert.equal(cityNameKey(" Bihar  Sharif "), cityNameKey("BiharSharif"));
  });

  test("collapses a renamed city onto its current name", () => {
    assert.equal(cityNameKey("Pondicherry"), cityNameKey("Puducherry"));
    assert.equal(cityNameKey("Bangalore"), cityNameKey("Bengaluru"));
    assert.equal(cityNameKey("Gurgaon"), cityNameKey("Gurugram"));
    assert.equal(cityNameKey("Calcutta"), cityNameKey("Kolkata"));
  });

  test("but never collapses two different cities", () => {
    assert.notEqual(cityNameKey("Karaikal"), cityNameKey("Mahe"));
    assert.notEqual(cityNameKey("Ozhukarai"), cityNameKey("Yanam"));
    assert.notEqual(cityNameKey("Pune"), cityNameKey("Puri"));
  });
});
