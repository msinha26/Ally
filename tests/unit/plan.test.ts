/* The settle-in plan's shape, from the PM's feedback of 2026-12-07.

   Her rules, verbatim, pinned here so none can drift:
   1. "if the user has not found the place yet to stay, then in that case,
      asking him to find pharmacy store, MetroCard is not required because
      it depends upon where the user is choosing to live"
   2. "if the user is moving from one state to another, he will never need
      a new SIM. That suggestion should never be given"
   3. Fares are information, never a task to "find the rates": the travel
      section names the modes (Ola, Uber, Rapido, Namma Yatri), says the
      app's own estimate is the latest information, and meter taxis run at
      a fixed per-km rate. "this should be just an information in the
      settle in. It's not a plan."
   4. The sequence: "housing becomes the first thing ... then stores
      nearby, essential stores, grocery stores, medical stores, hospital.
      Then it could be salons, apparel, garment store, everyday item store.
      Or it could also be certain malls. Then it could be eateries and
      cafes and, you know, parks."
   5. Her own items, her own place: "the user can have an option to add
      any item ... she wants this learn dance class to be before this
      item" - inserted exactly before the item she names.

   Run: node --test tests/unit/plan.test.ts (the store is imported the way
   the app imports it; identities come from real signups, like the
   behaviour suite). */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";

function asNewcomer(): void {
  const r = auth.createAccount({ email: `plan-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

function titles(): string[] {
  return store.planView().groups.flatMap((g) => g.steps).map((s) => s.title);
}

beforeEach(() => {
  store.resetForTests?.();
  asNewcomer();
});

describe("the settle-in plan follows the PM's sequence (2026-12-07)", () => {
  test("housing is the first thing, and while there is no place it is the only task", () => {
    const view = store.planView();
    assert.equal(view.groups[0].group, "area");
    assert.match(view.groups[0].steps[0].title, /Select the area to stay/);
    /* PM rule 1: nothing that depends on where the person lives appears. */
    for (const t of titles()) assert.ok(!/metro card|pharmacy|medical store|grocery|salon|Wi-Fi/i.test(t), `shown too early: ${t}`);
  });

  test("finding a place reveals the dependent steps, in the PM's order", () => {
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    /* The housing step is done, so "Select the area to stay" no longer applies
       (its own rule is hasPlace: false): the plan is now everything that
       depends on where the person lives, in the PM's order. */
    const order = store.planView().groups.map((g) => g.group);
    /* PM 2026-12-23: the done housing step STAYS on screen as done - it no
       longer applies (hasPlace: false) but must not vanish. */
    assert.deepEqual(order, ["area", "home", "essentials", "everyday", "leisure", "transport"]);
    const areaStep = store.planView().groups[0].steps[0];
    assert.match(areaStep.title, /Select the area to stay/);
    assert.equal(areaStep.status, "done");
    /* Housing, then the home, then essential stores and medical (grocery,
       medical store, hospital), then everyday and personal, then food and
       free time, then getting around. */
    const essentialTitles = store.planView().groups.find((g) => g.group === "essentials")!.steps.map((s) => s.title);
    assert.match(essentialTitles[0], /grocery/i);
    assert.match(essentialTitles[1], /Find medical store nearby/);
    assert.match(essentialTitles[2], /hospital/i);
  });

  test("a step whose content says hasPlace: true is hidden until it is true", () => {
    /* The newcomer marked the housing step done: the dependent steps exist. */
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    assert.ok(titles().some((t) => /metro card/i.test(t)));
  });

  test("a new SIM is never suggested (PM: never, for any move)", () => {
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    for (const t of titles()) assert.ok(!/SIM/i.test(t), `the SIM suggestion is back: ${t}`);
  });
});

describe("fares are information, not a task (PM 2026-12-07)", () => {
  test("the getting-around card exists, is not a step, and names the modes", () => {
    const view = store.planView();
    assert.ok(view.info.length >= 1, "the travel information card is gone");
    const card = view.info.find((i) => /Getting around/.test(i.title))!;
    /* Namma Yatri dropped 2026-12-14 ("ALL DEFAULT TO Bengaluru MUST BE
       REMOVED"): it runs in Bengaluru, and this card is shown to
       everyone, so it named a service most people cannot use as though
       it were theirs. The national three stay, and the card now says
       some cities have their own. */
    for (const mode of ["Ola", "Uber", "Rapido"]) {
      assert.ok(card.bodyMd.includes(mode), `mode missing from the card: ${mode}`);
    }
    assert.match(card.bodyMd, /peak hours/i);
    assert.match(card.bodyMd, /per kilometre/i);
    /* It is information: it never appears as a step with a Done or Skip. */
    for (const t of titles()) assert.ok(!/Getting around/.test(t), "the info card leaked into the steps");
  });
});

describe("the person's own items, in the person's own sequence", () => {
  test("an added item sits exactly before the item they named", () => {
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    const before = store.planView().groups.find((g) => g.group === "essentials")!.steps[0];
    store.addCustomPlanStep("Find a dance class nearby", before.id);
    const essentials = store.planView().groups.find((g) => g.group === "essentials")!.steps;
    assert.equal(essentials[0].title, "Find a dance class nearby");
    assert.equal(essentials[1].title, before.title);
  });

  test("an added item counts in progress and can be done", () => {
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    const target = store.planView().groups.flatMap((g) => g.steps)[1];
    store.addCustomPlanStep("Find a dance class nearby", target.id);
    const mine = store.planView().groups.flatMap((g) => g.steps).find((s) => s.title === "Find a dance class nearby")!;
    assert.equal(store.planView().progress.total, 15); /* 15 checked-content items, minus FRRO (not from abroad), plus her own; the done housing item stays counted */
    store.setPlanStep(mine.id, "done");
    /* The done housing step stays visible as done (PM 2026-12-23), so the
       count includes it. */
    assert.equal(store.planView().groups.flatMap((g) => g.steps).find((s) => s.title === "Find a dance class nearby")!.status, "done");
    assert.ok(store.planView().progress.done >= 1);
  });

  test("an empty title is ignored", () => {
    const before = store.planView().progress.total;
    store.addCustomPlanStep("   ", null);
    assert.equal(store.planView().progress.total, before);
  });
});

describe("PM 2026-12-23: nothing renders after the Getting-around guide card", () => {
  test("the guide card is the LAST element of its section", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "plan", "PlanSection.tsx"), "utf8");
    assert.ok(src.indexOf("steps.map((s) =>") < src.indexOf("info.map((i) =>"),
      "to-do rows render before the guide card, so no to-do card follows it");
  });

  test("a done step that no longer applies stays on the plan", () => {
    const housing = store.planView().groups[0].steps[0];
    store.setPlanStep(housing.id, "done");
    const still = store.planView().groups[0].steps.find((s) => s.id === housing.id);
    assert.ok(still, "the done housing step must not vanish");
    assert.equal(still!.status, "done");
  });
});
