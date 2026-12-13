/* PM 2026-12-14: "What the user likes about native place and the place
   he/sahe moved from can be mapped to likes and shown here" - the
   Profile's Likes row, which read "not set yet". */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { sanitizeExtracted } from "../../src/frontend/lib/clarify.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");

function someone() {
  areas.setAreaFetcherForTests(async () => []);
  store.resetStore();
  const r = auth.createAccount({ email: "l@test.com", password: "Correct-Horse-9", via: "email" });
  if ("error" in r) throw new Error(r.error);
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

describe("what they like about home becomes their Likes", () => {
  test("the starter finally has a field to pin into", () => {
    assert.equal(
      sanitizeExtracted({ native_place_likes: "natural beauty" } as never, {}).native_place_likes,
      "natural beauty",
      "it was asked, answered, and went nowhere until 2026-12-14");
  });

  test("one line becomes several likes, in their own words", () => {
    someone();
    store.applyOnboardingAnswers(
      { native_place_likes: "natural beauty, the food and the quiet" } as never, "");
    assert.deepEqual(store.currentUser().interests,
      ["natural beauty", "the food", "the quiet"],
      "the taste signals match on phrases, so one long string helps nobody");
  });

  test("nothing is mapped onto a vocabulary of Ally's", () => {
    someone();
    store.applyOnboardingAnswers({ native_place_likes: "the dunes at sunset" } as never, "");
    assert.deepEqual(store.currentUser().interests, ["the dunes at sunset"]);
  });

  test("answering twice does not double them", () => {
    someone();
    store.applyOnboardingAnswers({ native_place_likes: "natural beauty" } as never, "");
    store.applyOnboardingAnswers({ native_place_likes: "Natural Beauty" } as never, "");
    assert.equal(store.currentUser().interests.length, 1);
  });

  test("the Profile row reads them, and the ranker already did", () => {
    const profile = readFileSync(join(F, "app/(app)/profile/page.tsx"), "utf8");
    assert.ok(profile.includes('<Row label="Likes" value={m.interests.join(", ")'),
      "the row was always there - it had no source");
    const s = readFileSync(join(F, "lib/store.ts"), "utf8");
    const build = s.slice(s.indexOf("async function buildPicksAsync"));
    assert.ok(build.includes("interests: currentUser().interests"),
      "so a like now shapes what is suggested, not just what is shown");
  });

  test("an empty or junk answer adds nothing", () => {
    someone();
    store.applyOnboardingAnswers({ native_place_likes: "  ,  ; and " } as never, "");
    assert.deepEqual(store.currentUser().interests, []);
  });
});
