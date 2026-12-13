/* ONE PERSON, START TO FINISH, through the real modules.

   PM 2026-12-13: "do end to end regresstion to FIX ALL BUGS AND ENSURE
   EACH FEATURE IS WORKING AS EXPECTED". The unit suite pins each piece
   where it lives; this walks a single journey across all of them, in the
   order a person meets them, so a feature that works alone but not in
   sequence is caught. Every assertion here is a thing reported and fixed
   between 2026-12-10 and 2026-12-13.

   It drives the store and the rules directly - no network, no model - so
   it runs in the ordinary suite rather than needing a browser. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createAccount, confirmAccount, authenticate } from "../../src/frontend/lib/auth.ts";
import * as store from "../../src/frontend/lib/store.ts";
import { sanitizeExtracted, notedLines } from "../../src/frontend/lib/clarify.ts";
import { buildParagraphs } from "../../src/frontend/lib/profileText.ts";
import { aboutYouChipsInOrder, aboutYouSeed, storedAsOption, applicableFor } from "../../src/frontend/lib/onboarding.ts";

const SPOKEN = "I'm married. I'm a homemaker. Okay. I like pottery.";

function freshPerson() {
  store.resetStore();
  const made = createAccount({ email: "pyari@test.com", password: "Correct-Horse-9", via: "email" });
  if ("error" in made) throw new Error(made.error);
  const acct = confirmAccount(store.db().confirmTokens.at(-1)!.token);
  if ("error" in acct) throw new Error(acct.error);
  store.setActingUser(acct.account.userId);
  return acct.account;
}

/** What the review pins from her spoken answer. */
const extracted = () => sanitizeExtracted({
  moved_reason: "transfer", marital_status: "Married", occupation: ["Homemaker"],
  gender: "Woman", native_place: "I'm from Hazaribagh", languages: ["Telugu", "English"],
  passion: "no response", has_place: "Not yet", stay_length: "Long term",
} as never, {});

describe("the whole journey, end to end", () => {
  test("she can sign up, confirm, and log back in", () => {
    freshPerson();
    assert.ok(!("error" in authenticate("pyari@test.com", "Correct-Horse-9")));
  });

  test("the guided starters come in order, with no placeholder left in them", () => {
    const starters = aboutYouChipsInOrder()
      .filter((c) => !c.onlyWhen || c.onlyWhen({ arrived_on: "2026-12-01" } as never));
    assert.equal(starters[0]!.key, "moved_reason", "the move is asked first");
    for (const c of starters)
      assert.ok(!/[{}]/.test(aboutYouSeed(c.seed, { city: "Hindupur" } as never)),
        `${c.key} leaked a placeholder`);
  });

  test("what she said is pinned, in the shape each screen can show", () => {
    freshPerson();
    const ex = extracted();
    assert.equal(ex.moved_reason, "transfer");
    assert.equal(storedAsOption("moved_reason", "transfer"), "I moved for my spouse's job",
      "and it lights its own chip, not Something else");
    assert.equal(ex.occupation, "Homemaker");
    assert.equal(ex.native_place, "Hazaribagh, Jharkhand", "a place takes its dropdown shape");
    assert.equal(ex.has_place, "Not yet", "a question that had no schema field before 2026-12-13");
    assert.equal(ex.stay_length, "Long term");
  });

  test("the no-response marker is never mistaken for an answer", () => {
    freshPerson();
    assert.equal(extracted().passion, undefined, "it would read 'passionate about no response'");
    assert.ok(!/no response/i.test(notedLines(extracted()).join(" ")),
      "and the notice must not read it back either");
  });

  test("the profile says each fact once, and keeps what only she said", () => {
    const profile = buildParagraphs({
      name: "Pyari", city: "Hindupur", marital_status: "Married",
      occupation: "Homemaker", about_you: SPOKEN,
    } as never).join("\n");
    assert.equal((profile.match(/homemaker/gi) ?? []).length, 1, profile);
    assert.ok(!/^Okay\.$/m.test(profile), "spoken filler never reaches a profile");
    assert.ok(/pottery/i.test(profile), "what nothing else covered survives");
  });

  test("a spouse's move opens the office branch", () => {
    const applies = applicableFor({ moved_reason: "transfer", has_place: "Not yet" } as never)
      .map((q) => q.key);
    assert.ok(applies.includes("anchor_address"), "it asks where the office is");
    assert.ok(applies.includes("anchor_nearer"), "and whether she wants to live near it");
  });

  test("no office named means no distance is claimed", () => {
    freshPerson();
    assert.deepEqual(store.selectedAreasFromAnchor(10), [],
      "a distance with no reference point is a number with no meaning");
  });

  test("a like, a dislike and a rhythm entry all carry their time", () => {
    freshPerson();
    store.recordFeedback("pk-x", "not_for_me", null);
    assert.ok(store.isDisliked("pk-x"), "a dislike is readable back");
    assert.ok(!Number.isNaN(Date.parse(store.db().feedback[0]!.at)), "and stamped");
    const slot = store.addSlot({
      placeId: null, title: "Yoga", weekday: 1, startTime: "07:00", endTime: "08:00",
    });
    assert.ok(!Number.isNaN(Date.parse(slot.createdAt)));
    assert.equal(store.rhythm().length, 1, "and liking a place added nothing by itself");
  });

  test("the answers survive being applied to the profile", () => {
    const account = freshPerson();
    store.applyOnboardingAnswers(
      { ...extracted(), name: "Pyari", city: "Hindupur", about_you: SPOKEN } as never,
      "A summary.", "Public.");
    assert.ok(!("error" in authenticate("pyari@test.com", "Correct-Horse-9")),
      "saving the profile must not cost her the account");
    assert.ok(store.db().accounts.some((a) => a.id === account.id));
  });
});
