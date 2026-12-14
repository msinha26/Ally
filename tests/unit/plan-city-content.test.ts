/* The plan's city content (PM rule 2026-12-09, verbatim: "Remove seeded
   data - Bangalore. Always inform about the city the user has moved to.
   Fetch data about the city from latest credible sources only considering
   today's date").

   Pinned here so none of it can drift:
   1. The seeded content items carry NO city's data any more - no
      Bengaluru, no BESCOM, no Namma Metro, no ACT Fibernet, no Airtel,
      no BMRCL link. They are skeletons: the sequence and the conditions,
      with wording that is true in any Indian city.
   2. The plan always informs about the city the person moved to: the
      getting-around card is titled "Getting around <their city>" and the
      source line says "Ally checked content, <their city>". A person
      whose onboarding named no city gets "your city", never a seeded
      other city.
   3. The content is fetched as of TODAY: the store keeps one row per
      user + city + day, the checked date on every row is today's, a
      row from an earlier day is flagged stale (computed, never shown),
      and a new day's fetch replaces the old one.
   4. The model's reply is judged: only the app's own item keys survive,
      strings are capped, links must be https, and an off-spec reply
      falls back to the honest city-agnostic composition rather than
      reaching the screen. */

import { test, describe, beforeEach } from "node:test";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as seed from "../../src/frontend/lib/seed.ts";
import * as planContent from "../../src/frontend/lib/planContent.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import { PLAN_CITY_PROMPT, PROMPT_PARTS, composeSystemPrompt } from "../../src/frontend/lib/prompts/compose.ts";

const ROOT = join(import.meta.dirname, "../../src/frontend/lib/prompts");

function asNewcomer(city?: string): string {
  const r = auth.createAccount({ email: `plan-city-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  if (city) store.applyOnboardingAnswers({ city }, "");
  return r.account.userId;
}

beforeEach(() => {
  store.resetForTests?.();
  asNewcomer();
});

describe("no city's data is seeded any more (PM rule 2026-12-09)", () => {
  test("the content items carry no Bengaluru specifics", () => {
    for (const ci of seed.contentItems) {
      const text = [ci.title, ci.bodyMd, ...ci.phoneNumbers, ...ci.officialLinks.map((l) => `${l.label} ${l.url}`)].join(" ");
      assert.doesNotMatch(text, /Bengaluru|Bangalore|BESCOM|Namma Metro|ACT Fibernet|Airtel|bmrc\.co\.in/i, `seeded city data survived in ${ci.id}`);
    }
  });

  test("the plan view names the person's city, never another city's data", async () => {
    /* PM rule 2026-12-09, verbatim: "Remove ALL the seeded Bangalore data
       from the Plan screen. Only show data fror the city the user moved
       to." A fresh account has not named a city yet, so it has NO city:
       the plan says "your city" and shows no other city's name. */
    const view = store.planView();
    const seen = JSON.stringify(view);
    assert.doesNotMatch(seen, /Bengaluru/, "the plan still names the seeded city");
    const card = view.info.find((i) => /Getting around/.test(i.title))!;
    assert.equal(card.title, "Getting around your city");
    assert.equal(card.source.name, "Ally checked content, your city");
    assert.equal(card.source.lastCheckedAt, seed.TODAY());
    /* A person who moved to Pune is informed about Pune, and Bengaluru is
       gone from their screen entirely. */
    asNewcomer("Pune");
    await store.ensureCityPlanContent();
    const pune = JSON.stringify(store.planView());
    assert.doesNotMatch(pune, /Bengaluru/, "the plan still names another city");
    assert.match(pune, /Getting around Pune/);
  });
});

describe("the plan always informs about the city the user moved to", () => {
  test("the card and every source line name the person's own city", async () => {
    asNewcomer("Pune");
    await store.ensureCityPlanContent();
    const view = store.planView();
    const card = view.info.find((i) => /Getting around/.test(i.title))!;
    assert.equal(card.title, "Getting around Pune");
    assert.equal(card.source.name, "Ally checked content, Pune");
    for (const g of view.groups) {
      for (const s of g.steps) {
        if (!s.custom) assert.equal(s.source.name, "Ally checked content, Pune");
      }
    }
  });

  test("the getting-around card keeps the PM's own fare rule (2026-12-07)", async () => {
    asNewcomer("Pune");
    await store.ensureCityPlanContent();
    const card = store.planView().info.find((i) => /Getting around/.test(i.title))!;
    /* Namma Yatri dropped 2026-12-14 ("ALL DEFAULT TO Bengaluru MUST BE
       REMOVED"): it runs in Bengaluru, and this card is shown to
       everyone, so it named a service most people cannot use as though
       it were theirs. */
    for (const mode of ["Ola", "Uber", "Rapido"]) {
      assert.ok(card.bodyMd.includes(mode), `mode missing from the card: ${mode}`);
    }
    assert.match(card.bodyMd, /peak hours/i);
    assert.match(card.bodyMd, /per kilometre/i);
  });
});

describe("the content is fetched as of today (PM: \"considering today's date\")", () => {
  test("one row per user + city + day, and the checked date is today", async () => {
    asNewcomer("Pune");
    await store.ensureCityPlanContent();
    await store.ensureCityPlanContent(); /* the same day: no second row */
    const userId = store.db().actingUserId;
    const rows = store.db().cityPlanContent.filter((r) => r.userId === userId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].asOf, seed.TODAY());
    const card = store.planView().info[0];
    assert.equal(card.source.lastCheckedAt, seed.TODAY());
    assert.equal(card.source.stale, false);
  });

  test("an earlier day's row is stale (computed, never shown)", async () => {
    asNewcomer("Pune");
    await store.ensureCityPlanContent();
    const userId = store.db().actingUserId;
    store.db().cityPlanContent.find((r) => r.userId === userId)!.asOf = "2020-01-01";
    const card = store.planView().info[0];
    assert.equal(card.source.stale, true);
    assert.equal(card.source.lastCheckedAt, "2020-01-01");
  });

  test("the store does not read a stale day's row as if it were today's", () => {
    /* planView without a fetch for today falls back to the skeleton and
       stamps today, so nothing from an old seed date is ever shown. */
    const card = store.planView().info[0];
    assert.equal(card.source.lastCheckedAt, seed.TODAY());
    assert.equal(card.source.stale, false);
  });
});

describe("the model's reply is judged (the sanitizer)", () => {
  test("only the app's own item keys survive", () => {
    const out = planContent.sanitizeCityItems({
      items: [
        { key: "ci-power", title: "Open an electricity account", body: "The city's distribution company.", phoneNumbers: [], officialLinks: [] },
        { key: "ci-not-a-real-key", title: "Borrowed", body: "Should be dropped.", phoneNumbers: [], officialLinks: [] },
      ],
    });
    assert.ok(out);
    assert.deepEqual(Object.keys(out), ["ci-power"]);
  });

  test("bad items are dropped, never repaired, and links must be https", () => {
    const out = planContent.sanitizeCityItems({
      items: [
        { key: "ci-power", title: "", body: "no title is dropped", phoneNumbers: [], officialLinks: [] },
        { key: "ci-wifi", title: "Get Wi-Fi at home", body: "Book a connection with a provider that serves your building.", phoneNumbers: [], officialLinks: [{ label: "Official", url: "http://not-https.example" }] },
      ],
    });
    assert.ok(out);
    assert.deepEqual(Object.keys(out), ["ci-wifi"]);
    assert.deepEqual(out!["ci-wifi"].officialLinks, []);
  });

  test("off-spec replies fall back to the honest city-agnostic composition", () => {
    assert.equal(planContent.sanitizeCityItems({ items: [] }), null);
    assert.equal(planContent.sanitizeCityItems("not an object"), null);
    const generic = planContent.genericCityItems("Pune");
    assert.match(generic["ci-getting-around"].title, /Getting around Pune/);
    for (const item of Object.values(generic)) {
      assert.doesNotMatch(`${item.title} ${item.body}`, /Bengaluru|BESCOM|Namma Metro/i);
    }
  });
});

describe("a fact answer names the person's city, never a seeded other city", () => {
  /* PM rule 2026-12-09, verbatim: "Only the city where the user moved in
     MUST be shown" and "Remove ALL the seeded Bangalore data from the
     Plan screen. Only show data fror the city the user moved to." The
     ask flow's fact answers used to cite a hardcoded "Ally checked
     content, Bengaluru" for everyone; they now cite the person's own
     city (or "your city" until onboarding names it), with today's
     checked date. */
  test("the answer's source is the person's own city, checked today", async () => {
    /* The REGISTRY needs a city to serve areas from; the PERSON still has
       none, which is what this test is about. The test hook marks the
       registry without touching the account, so the source line below
       still has to say "your city". */
    /* The continuity areas are no longer merged in by production code (PM
   2026-12-14: "REMOVE ALL BANGALORE . BENGALURU SEED DATA FOR LOCATION /
   AREA/ CITY"). This suite's fixture lives in those Bengaluru areas, so
   it installs them itself rather than inheriting them from the app. */
areas.setContinuityForTests(fixtureAreas);
/* There is no default city any more, so the suite names its own. */
areas.setActiveCity("city-blr");
areas.setAreaFetcherForTests(async () => []);
    await areas.getAreas();
    store.applyOnboardingAnswers({ home_area: "HSR Layout" }, "");
    const { request } = await store.createRequest({ questionText: "how do I open an electricity account", areaId: "area-kora" });
    assert.equal(request.status, "answered");
    const a = request.answer![0];
    /* This account has not named a city: no city name is shown at all. */
    assert.equal(a.source.name, "Ally checked content, your city");
    assert.equal(a.source.date, seed.TODAY());
    assert.doesNotMatch(`${a.text} ${a.source.name}`, /Bengaluru|BESCOM/, "a fact answer still names the seeded city");
  });

  test("no hardcoded city name survives in the fact path", () => {
    /* The name follows the account's city at run time (myCityNameOf); the
       hardcoded string is gone from the store for every surface. */
    const storeSource = readFileSync(join(import.meta.dirname, "../../src/frontend/lib/store.ts"), "utf8");
    assert.doesNotMatch(storeSource, /Ally checked content, Bengaluru/, "a hardcoded city name survived in the store");
  });
});

describe("the call's prompt (plan-city-content.v1.md)", () => {
  test("is registered and composes with the shared blocks", () => {
    assert.equal(PLAN_CITY_PROMPT, "plan-city-content.v1.md");
    const template = readFileSync(join(ROOT, PLAN_CITY_PROMPT), "utf8");
    for (const part of PROMPT_PARTS) {
      assert.ok(template.includes(`## ${part}`), `missing PRD 12.3 part: ${part}`);
    }
    const composed = composeSystemPrompt(PLAN_CITY_PROMPT, [ROOT]);
    /* The PM's three rules are the prompt's contract: the person's own
       city only, today's date, latest credible sources only. */
    assert.match(composed, /today's date/i);
    assert.match(composed, /credible/i);
    assert.match(composed, /Never invent a phone number, a URL, a provider, an operator or a fare/i);
    assert.doesNotMatch(composed, /Bengaluru/, "the prompt's own text must not carry the seeded city");
  });
});
