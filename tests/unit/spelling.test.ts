import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { correctSpelling } from "../../src/frontend/lib/spelling.ts";
import { revoiceAboutYou } from "../../src/frontend/lib/profileText.ts";

describe("correctSpelling", () => {
  test("the PM's reported typos are corrected", () => {
    assert.equal(
      correctSpelling("a tome to catchup with friend"),
      "a time to catch up with friends"
    );
    assert.equal(
      correctSpelling("Biryani and cholde bathure"),
      "Biryani and chhole bhature"
    );
  });

  test("case is preserved, unknown words are untouched", () => {
    assert.equal(correctSpelling("Tome to catchup with Freind"), "Time to catch up with Friend");
    assert.equal(correctSpelling("a perfectly fine sentence"), "a perfectly fine sentence");
  });
});

describe("the profile echoes the person's words with typos corrected", () => {
  test("the exact PM report sentence (2026-12-03)", () => {
    const out = revoiceAboutYou(
      "A free evening for me is a tome to catchup with friend. " +
      "Food: I love Biryani and cholde bathure."
    );
    assert.ok(out.includes("A free evening for you is a time to catch up with friends"), out);
    assert.ok(out.includes("Food-wise, you love Biryani and chhole bhature"), out);
    assert.ok(!out.includes("tome"), out);
    assert.ok(!out.includes("cholde"), out);
  });
});
