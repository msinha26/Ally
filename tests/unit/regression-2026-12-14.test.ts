import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { rulesSummaries, sanitizeSummaries } from "../../src/frontend/lib/summarize.ts";

/* Two defects found in the end-to-end sweep of 2026-12-14, both of the
   shape the PM asked about: "ALL DEFAULT TO Bengaluru MUST BE REMOVED". */

describe("having a place is an ANSWER, not only a ticked step", () => {
  /* profile().hasPlace was set in exactly one place - when someone marks
     "Select the area to stay" done - so a person who answered "Yes" in
     onboarding was still treated as looking, and their whole settle-in
     plan (Wi-Fi, electricity, gas, groceries, a doctor...) stayed locked
     behind a step they had no reason to tick. Home read the ANSWER, so
     the two disagreed. */
  beforeEach(() => {
    store.resetStore();
    const r = auth.createAccount({ email: "plan@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(r.token);
    store.setActingUser(r.account.userId);
  });

  const stepCount = () => store.planView().groups.flatMap((g) => g.steps).length;

  test("answering Yes unlocks the settle-in plan", () => {
    store.applyOnboardingAnswers({ city: "Gangtok", has_place: "Yes", stay_length: "Long term" } as never, "");
    assert.equal(store.profile().hasPlace, true);
    assert.ok(stepCount() > 5, `expected the plan to fill, got ${stepCount()} step(s)`);
  });

  test("answering No still shows only the one step that applies", () => {
    store.applyOnboardingAnswers({ city: "Gangtok", has_place: "No", stay_length: "Long term" } as never, "");
    assert.equal(store.profile().hasPlace, false);
    const titles = store.planView().groups.flatMap((g) => g.steps).map((s) => s.title);
    assert.deepEqual(titles, ["Select the area to stay"],
      "nothing that depends on where they live may appear before they have a place");
  });

  test("ticking the step still works for someone who finds a place later", () => {
    store.applyOnboardingAnswers({ city: "Gangtok", has_place: "No" } as never, "");
    const step = store.planView().groups.flatMap((g) => g.steps)[0]!;
    store.setPlanStep(step.id, "done");
    assert.equal(store.profile().hasPlace, true);
  });
});

describe("a summary may name only THIS person's cities", () => {
  /* Bengaluru and Bangalore were allowed unconditionally, as "the app's
     own city". Ally has no own city. */
  const SAIRANG = { name: "billu", city: "Sairang", moved_from: "Ambala, Haryana" };
  const pub = (s: string) => ({ summary_private: "You are billu.", summary_public: s });

  test("a city they never named is refused", () => {
    assert.equal(sanitizeSummaries(pub("I'm billu, settling into Bengaluru."), SAIRANG), null,
      "she is moving to Sairang; Bengaluru is an invented fact about her");
  });

  test("their own city is fine", () => {
    assert.ok(sanitizeSummaries(pub("I'm billu, new to Sairang."), SAIRANG));
  });

  test("so is the city they moved from", () => {
    assert.ok(sanitizeSummaries(pub("I'm billu, new to Sairang. I miss Ambala."), SAIRANG));
  });

  test("Bengaluru is fine for someone actually moving there", () => {
    assert.ok(sanitizeSummaries(pub("I'm Aarav, new to Bengaluru."),
      { name: "Aarav", city: "Bengaluru" }));
  });

  test("no unconditional allowance survives in the source", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/lib/summarize.ts"), "utf8");
    const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/"bengaluru", "bangalore"/.test(bare),
      "the app has no own city to allow by default");
  });

  test("the deterministic composition still works with no city at all", () => {
    const r = rulesSummaries({ name: "nobody" });
    assert.ok(!/bengaluru/i.test(r.summaryPublic + r.summaryPrivate));
  });
});

test("no Bengaluru-only service is named in content shown to everyone", () => {
  const seed = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/lib/seed.ts"), "utf8");
  /* The getting-around card is shown in every city, so it may not name a
     service that runs in one (PM 2026-12-14). */
  assert.ok(!/Namma Yatri/i.test(seed),
    "a card everyone sees must not name a service most of them cannot use");
});
