import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import * as store from "../../src/frontend/lib/store.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as rules from "../../src/frontend/lib/rules.ts";
import { isRealLandmark } from "../../src/frontend/lib/integrations/geocoding.ts";
import { toGoogleTypes } from "../../src/frontend/lib/integrations/places.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

/* PM 2026-12-14, verbatim: "When user entered landmark - tibet road, AI
   must display the curated recommendation by analysing user information
   (profile, likes, etc) and list of AREAS, events etc fetched by the API
   for the landmark. Currently, no curation is fetched when user enters
   landmark. ... Ensure that if user enters landmark, or tabs to ensure
   that system fetches current location, then area selection in dropdown
   must default to 'not selected'. At any time, user do any of the 3 -
   select area from dropdown or enter landmark or select so that browser
   fetches current location. If user selects landmark, then current
   location (if fetched) should be reset. If user selects current
   location ... then area dropdown must default to not selected, and
   landmark value entered must be removed from the textbox."

   Three controls, one question. Each sets the area curation runs on and
   clears the other two, and only a pick from the dropdown shows IN the
   dropdown. */

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: "where@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
});

describe("a typed landmark curates, instead of only captioning", () => {
  test("THE REPORT: a landmark naming an area sets the area curation runs on", async () => {
    const { areaId, notFound } = await store.resolveLandmark("near Koramangala 5th block");
    assert.equal(notFound, false, "a landmark inside a known area must be placeable");
    assert.ok(areaId, "and it must resolve to an area");
    store.setSearchFromLandmark("near Koramangala 5th block", areaId);
    assert.equal(store.searchAreaId(), areaId, "curation runs on the landmark's area");
  });

  test("a landmark nothing can place keeps the words and curates nowhere", async () => {
    /* NOT "Tibet Road": with a live key that resolves perfectly (it is a
       real road in Gangtok and lands in Upper Sichey). The unplaceable
       case is text no map answers to, and the honest result is that it
       could not be placed - never a silent empty rail. */
    const { areaId, notFound } = await store.resolveLandmark("qqzz not a place at all");
    assert.equal(notFound, true);
    assert.equal(areaId, null);
    store.setSearchFromLandmark("qqzz not a place at all", areaId);
    assert.equal(store.searchOrigin(), "landmark", "the words are still the person's");
  });

  test("the landmark's point is a search origin and is never STORED", async () => {
    /* SUPERSEDED 2026-12-20, and by something stricter. This used to assert
       the client returned no coordinate at all - the type had no field for
       one, which was the control. The PM then asked for curation built from
       what the API returns FOR THE LANDMARK, and measuring everything from
       the area's centroid could not do that: two landmarks at opposite ends
       of one area gave identical curation.

       So the point is returned now, and the rule it was protecting is
       enforced where it actually matters - nothing may KEEP it. It is
       resolved inside the build that searches from it and discarded with it
       (PRD 10.3, R-05, R-08). */
    const r = await store.resolveLandmark("near Koramangala 5th block");
    store.setSearchFromLandmark("near Koramangala 5th block", r.areaId);

    const me = store.currentUser() as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(me)) {
      assert.ok(!/lat|lng|latitude|longitude|point|coord/i.test(k),
        `the user record must not hold ${k} (PRD 10.3, R-08)`);
      assert.ok(typeof v !== "object" || v === null || !("lat" in (v as object)),
        `the user record must not hold a coordinate under ${k}`);
    }
    /* db().requests is serialised into the dev-state file, so a point on a
       request would be a point on disk. */
    for (const req of store.db().requests) {
      for (const k of Object.keys(req as unknown as Record<string, unknown>))
        assert.ok(!/lat|lng|latitude|longitude|point|coord/i.test(k),
          `a request must not carry ${k}`);
    }
  });
});

describe("only one of the three says where, at any time", () => {
  test("a landmark leaves the dropdown showing nothing chosen", async () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchArea(area.id);
    assert.equal(store.selectedAreaId(), area.id, "a pick from the dropdown shows there");

    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    /* PM 2026-12-14, reaffirmed 2026-12-16: a landmark is not a pick from
       the dropdown, so the dropdown shows nothing chosen... */
    assert.equal(store.selectedAreaId(), "", "landmark origin: dropdown not-selected");
    assert.equal(store.searchAreaId(), area.id, "...but curation still runs on the landmark's area");
  });

  test("the current location clears the landmark and the dropdown", () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.ok(store.currentUser().searchLandmark);

    store.setSearchFromPosition(areas.areaByName("Indiranagar")!.id);
    assert.equal(store.currentUser().searchLandmark, null, "the landmark box is emptied");
    assert.equal(store.selectedAreaId(), "", "position origin: dropdown not-selected (12-14, reaffirmed 12-16)");
    assert.equal(store.searchOrigin(), "position");
  });

  test("picking an area clears a landmark and a fetched position", () => {
    store.setSearchFromPosition(areas.areaByName("Indiranagar")!.id);
    const area = areas.areaByName("HSR Layout")!;
    store.setSearchArea(area.id);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.currentUser().searchLandmark, null);
    assert.equal(store.selectedAreaId(), area.id);
  });

  test("clearing the landmark box clears only the LABEL - a resolved area stays put (PM 2026-12-27)", () => {
    store.setSearchFromLandmark("near Koramangala 5th block", areas.areaByName("Koramangala")!.id);
    store.setSearchFromLandmark("", null);
    assert.equal(store.currentUser().searchLandmark, null, "the label is cleared");
    assert.equal(store.currentUser().searchAreaId, areas.areaByName("Koramangala")!.id,
      "the resolved area is NOT wiped by an empty clear - that is what wedged the dropdown pick after a failed landmark");
  });
});

describe("an unplaceable landmark is said so, not silently answered elsewhere", () => {
  test("it does NOT fall back to the home area", () => {
    const home = areas.areaByName("HSR Layout")!;
    store.setSearchArea(home.id);
    store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");

    store.setSearchFromLandmark("qqzz not a place at all", null);
    assert.equal(store.searchAreaId(), "",
      "curating the home area while the screen names a place Ally could not find answers a question nobody asked");
  });

  test("a placed landmark does curate", () => {
    const area = areas.areaByName("Koramangala")!;
    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.equal(store.searchAreaId(), area.id);
  });

  test("the screen distinguishes 'nothing fits' from 'could not find that place'", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
    assert.match(src, /landmarkPlaced/);
    assert.match(src, /couldn&apos;t find \{landmark\} on the map/);
  });
});

describe("a landmark searches wider than an area, and the AI still ranks it", () => {
  test("PM 2026-12-14: 10 km for a landmark or a shared position, 5 km for an area", () => {
    const area = areas.areaByName("Koramangala")!;

    store.setSearchArea(area.id);
    assert.equal(store.searchRadiusKm(), rules.NEARBY_RADIUS_KM,
      "an area is a neighbourhood and stays one");

    store.setSearchFromLandmark("near Koramangala 5th block", area.id);
    assert.equal(store.searchRadiusKm(), rules.LANDMARK_RADIUS_KM);
    assert.equal(rules.LANDMARK_RADIUS_KM, 10, "the PM named ten kilometres");

    store.setSearchFromPosition(area.id);
    assert.equal(store.searchRadiusKm(), rules.LANDMARK_RADIUS_KM);
  });

  test("the home rails ask for that radius, not the fixed one", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
    const uses = (bare.match(/radiusKm: searchRadiusKm\(\)/g) ?? []).length;
    /* 2026-12-28: three now - the events rail is a registered request too
       (registerEventPicks), so that a bookmarked event has a real pick row
       to take its name and details from. It asks for the same radius for
       the same reason: the rule is that no rail hard-codes one. */
    assert.equal(uses, 3, "Essentials, For You and the events rail must all use it");
    assert.ok(!/radiusKm: \d+/.test(bare), "and none of them hard-codes a radius");
  });

  test("the fixed radius is in code, never in a prompt (constitution 6)", () => {
    const prompts = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/picks-writer.v1.md"), "utf8",
    );
    assert.ok(!/\b10\s?km\b/i.test(prompts), "the radius is a fixed rule, not something the model decides");
  });
});

describe("a landmark Google cannot place is refused, not rounded to the city", () => {
  /* Found 2026-12-14 against the live key: "a place that does not exist
     zzqq, Gangtok, India" answers OK with "Gangtok, Sikkim, India",
     partial_match true, types [locality, political] - Google falling
     back to the city in the query. Taken at face value that curates a
     real neighbourhood for a typo and tells the person Ally found it. */
  /* PM 2026-12-27, SECOND PASS: the refusal is by TYPE, not by the
     partial_match flag. The evidence above is a LOCALITY fallback and is
     still refused. But "Smruti Stambh, Anand" answers, live:
       OK, partial_match TRUE, types [premise, street_address],
       22.5397,72.9725 - a real point inside Anand
     and Nominatim returns ZERO results for it. Refusing that threw the
     point away, areaId came back null, and a landmark with no area gets
     "" from searchAreaId - no curation at all, which is what was
     reported. A partial match whose types are SPECIFIC is a real place
     near what was typed. */
  test("Google falling back to the CITY is not a landmark, partial or not", () => {
    assert.equal(isRealLandmark({ results: [{ partial_match: true, types: ["locality", "political"] }] }), false);
    assert.equal(isRealLandmark({ results: [{ partial_match: true, types: ["administrative_area_level_2"] }] }), false);
  });

  test("but a partial match on a SPECIFIC place still curates", () => {
    assert.equal(isRealLandmark({ results: [{ partial_match: true, types: ["premise", "street_address"] }] }), true);
    assert.equal(isRealLandmark({ results: [{ partial_match: true, types: ["route"] }] }), true);
  });

  test("a city or a region is not a landmark", () => {
    for (const types of [["locality", "political"], ["administrative_area_level_1"], ["country"], ["postal_code"]])
      assert.equal(isRealLandmark({ results: [{ types }] }), false, `${types.join(",")} is not a landmark`);
  });

  test("a real one is", () => {
    assert.equal(isRealLandmark({ results: [{ types: ["route"] }] }), true, "Tibet Road answers as a route");
    assert.equal(isRealLandmark({ results: [{ types: ["point_of_interest", "establishment"] }] }), true);
  });

  test("no results at all is not a landmark", () => {
    assert.equal(isRealLandmark({ results: [] }), false);
    assert.equal(isRealLandmark({}), false);
  });
});

describe("the three sections, and what each one fetches", () => {
  /* PM 2026-12-14, verbatim: "If area is selected from dropdown --> find
     essentials (STORS, HOSPITALS, CLINICS, PARK, SCHOOLS, COLLEGES,
     SALON) and non essentials(MALLS, CAFES, EATERIES ETS), AND events
     for the area. If landmark or geo coordinates are selected --> find
     essentials ... AND EVENTS WITHIN 10 KM OF landmark or geo
     coordinates. Then AI WIL EVALUATE THESE VALUES AND EVALUATE USER
     PROFILE AND PRFERENCES AND DECIDE THE FINAL LIST OF
     RECOMMENDATIONS - ESSENTIALS, 'You might like to explore these' and
     'Events' TO DISPLAY TO THE USER" */

  test("every kind the PM named has a word Ally can ask for", () => {
    /* Six of them had none, so they could not be requested however the
       question was phrased - an unknown category is dropped before the
       call. */
    for (const c of ["store", "hospital", "clinic", "park", "school", "college", "salon",
                     "mall", "cafe", "eatery"])
      assert.ok(toGoogleTypes([c]).length > 0, `"${c}" must map to a Google type`);
  });

  test("the essentials list is a basic human need, in the PM's own terms", () => {
    /* REDEFINED 2026-12-14: "Categorise someying as esstential if it is
       the basic need of human - provided education, provides food,
       provides water, provides clothes, provides health, treatment,
       cure and physical/mental well being." */
    for (const [need, c] of [
      ["education", "school"], ["education", "college"],
      ["food and water", "grocery"], ["clothes", "clothing"],
      ["health", "pharmacy"], ["health", "clinic"], ["health", "hospital"],
      ["treatment", "physio"],
      ["physical wellbeing", "gym"], ["mental wellbeing", "park"],
    ] as const)
      assert.ok(rules.ESSENTIAL_CATEGORIES.includes(c), `${need} needs ${c}`);
    /* PM 2026-12-20 EXTENDS the 12-14 definition rather than replacing
       it: "essentials such as hospitals, pharmacy, schools, grocery
       store, bus stand, metro station", and "essentials could be
       stationary shops too, Bank ATM, park too". Getting about, getting
       cash and buying what a new home needs are basic needs in the same
       sense - nobody says out loud that they like an ATM. A salon stays
       a want. */
    for (const c of ["transport", "bank", "store", "salon", "yoga or meditation"])
      assert.ok(rules.ESSENTIAL_CATEGORIES.includes(c), `${c} is a basic need since 2026-12-20`);
    assert.ok(!rules.NON_ESSENTIAL_CATEGORIES.includes("salon"), "no kind sits on two rails");
  });

  test("nothing is on two rails at once", () => {
    const both = rules.ESSENTIAL_CATEGORIES.filter((c) => rules.NON_ESSENTIAL_CATEGORIES.includes(c));
    assert.deepEqual(both, [], "a kind belongs to one rail");
  });

  test("the explore list is the PM's non-essentials", () => {
    for (const c of ["mall", "cafe", "eatery"])
      assert.ok(rules.NON_ESSENTIAL_CATEGORIES.includes(c));
  });

  test("essentials never widen by taste; the explore rail does", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const bare = src.replace(/\/\*[\s\S]*?\*\//g, "");
    /* CHANGED 2026-12-14: each rail's fixed list is now joined by what
       the HOUSEHOLD asks for - a vet with a pet, a playground with
       children (PM: "IF USER MOVED IN WITH PET ... SIMILARLY IF USER
       MOVED WITH GRAND PARENTS ...", "EVEN IF THEY HAVE MOVED WITH
       KIDS"). What this pins is unchanged: the essentials never widen
       by TASTE, the explore rail does. */
    /* CHANGED 2026-12-14 (again): each rail keeps its OWN list as its
       main search, and the kinds a household or an interest adds are
       fetched SEPARATELY - putting them in the same call diluted it,
       because Google returns the most prominent places across every
       type it is given. What this pins is unchanged: the essentials
       never widen by TASTE, the explore rail does. */
    assert.match(bare, /categories: rules\.ESSENTIAL_CATEGORIES,/);
    assert.match(bare, /categories: rules\.NON_ESSENTIAL_CATEGORIES,/);
    assert.match(bare, /nicheCategories: nicheOf\(rules\.ESSENTIAL_CATEGORIES,/);
    assert.match(bare, /nicheCategories: nicheOf\(rules\.NON_ESSENTIAL_CATEGORIES,/);
    const essLine = /categories: rules\.ESSENTIAL_CATEGORIES,[\s\S]{0,200}?\n/.exec(bare)?.[0] ?? "";
    assert.ok(essLine && !/widenByTaste/.test(essLine),
      "a hospital is a hospital whatever anyone likes");
    assert.match(bare, /widenByTaste: true,/);
  });

  test("events are fetched for Home at all - they were gated behind a keyword", () => {
    /* wantsEvents was a regex over questionText, and Home's own rails
       were worded without it in mind, so no event could ever appear. */
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.match(src, /export async function eventsForHome/);
    assert.match(src, /req\.wantsEvents\s*\n?\s*\?\?/, "the flag must be stated, not only guessed");
  });

  test("events follow the LANDMARK when there is one, and the area otherwise", async () => {
    const area = areas.areaByName("Koramangala")!;

    store.setSearchArea(area.id);
    let asked = "";
    setEventsClientForTests({
      async search({ areaName }) { asked = areaName; return { events: [], sourceName: "test" }; },
    });
    await store.eventsForHome();
    assert.equal(asked, "Koramangala", "an area search names the area");

    store.setSearchFromLandmark("Tibet Road", area.id);
    await store.eventsForHome();
    assert.ok(asked.includes("Tibet Road"),
      `a landmark search must name the landmark, got "${asked}"`);

    setEventsClientForTests(seedBackedEventsStubForTests);
  });

  test("the AI decides the final list from what was fetched", () => {
    /* The fetch is a fixed rule in code; the choosing is the model's, over
       the candidates and the person's profile (constitution 1 and 6). */
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.match(src, /rankPicks\(/, "the picks writer ranks the candidates");
  });
});

describe("the Curation dropdown defaults to the first area of the city (2026-12-15)", () => {
  test("with nothing chosen, the dropdown shows the first area and curation runs on it", () => {
    const first = areas.areasSnapshot()[0]!;
    assert.equal(store.selectedAreaId(), first.id,
      "the dropdown selects the first area by default");
    assert.equal(store.searchAreaId(), first.id,
      "and Essentials / For you / Events curate for that area by default");
    assert.equal(store.searchOrigin(), null, "a default is not a pick - no origin is claimed");
  });

  test("picking another area moves the curation to it", () => {
    const other = areas.areasSnapshot()[1]!;
    store.setSearchArea(other.id);
    assert.equal(store.selectedAreaId(), other.id);
    assert.equal(store.searchAreaId(), other.id);
    assert.equal(store.searchOrigin(), "area");
  });

  test("a landmark curates for the landmark's area while the dropdown shows nothing chosen", async () => {
    const { areaId } = await store.resolveLandmark("near Koramangala 5th block");
    store.setSearchFromLandmark("near Koramangala 5th block", areaId);
    assert.equal(store.searchAreaId(), areaId, "curation runs on the landmark area");
    assert.equal(store.selectedAreaId(), "", "the dropdown itself shows not-selected");
  });

  test("a fetched position curates for the resolved area while the dropdown shows nothing chosen", () => {
    const area = areas.areaByName("Indiranagar")!;
    store.setSearchFromPosition(area.id);
    assert.equal(store.searchAreaId(), area.id, "curation runs on the located area");
    assert.equal(store.selectedAreaId(), "");
    assert.equal(store.searchOrigin(), "position");
  });

  test("validation: dropdown, landmark and position are mutually exclusive - the last one wins", () => {
    const a = areas.areaByName("HSR Layout")!;
    const b = areas.areaByName("Indiranagar")!;
    store.setSearchArea(a.id);
    store.setSearchFromLandmark("near Koramangala 5th block", areas.areaByName("Koramangala")!.id);
    assert.equal(store.searchOrigin(), "landmark");
    assert.equal(store.currentUser().searchAreaId, areas.areaByName("Koramangala")!.id);
    store.setSearchFromPosition(b.id);
    assert.equal(store.searchOrigin(), "position");
    assert.equal(store.currentUser().searchLandmark, null, "landmark cleared");
    assert.equal(store.searchAreaId(), b.id);
    store.setSearchArea(a.id);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.currentUser().searchLandmark, null);
    assert.equal(store.searchAreaId(), a.id);
  });

  test("an empty city list invents no default", () => {
    areas.resetAreasForTests("city-blr", []);
    assert.equal(store.selectedAreaId(), "");
    assert.equal(store.searchAreaId(), "");
  });
});

describe("the curation dropdown keeps the pick and says work is happening (PM 2026-12-15)", () => {
  const SRC = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");

  test("the wait is visible via useFormStatus, pending for the whole server round-trip", () => {
    /* useFormStatus (not useTransition) is what stays pending across a form
       action's revalidation; the note renders INSIDE the area form. */
    assert.match(SRC, /import \{ useFormStatus \} from "react-dom"/);
    assert.match(SRC, /const \{ pending \} = useFormStatus\(\)/);
    assert.match(SRC, /<FetchingNote areas=\{areas\} chosen=\{chosen\} \/>/,
      "the note must be a descendant of the area form for useFormStatus to see it");
    assert.match(SRC, /Preparing a recommendation for \{name\}/);
    /* PM 2026-12-27, proposal B: the area wait shows the animated "ll"
       wordmark + "Just a moment" + the area subline, same as the loaders. */
    assert.match(SRC, /ally-loader-logo ally-loader-logo-sm/);
    assert.match(SRC, /ally-loader-h">Just a moment</);
    assert.match(SRC, /Preparing a recommendation for \{name\} …/);
    assert.match(SRC, /\{name \? <>Preparing a recommendation for \{name\} …<\/> : <>Preparing a recommendation …<\/>\}/);
    /* PM 2026-12-27: the LANDMARK form's note is neutral - while a landmark
       submit is pending, the resolved area is not known yet, so the card
       must not name the previous area ("test" showed "Abupur"). */
    assert.match(SRC, /<FetchingNote areas=\{areas\} chosen=\{chosen\} neutral \/>/);
    // PM 2026-12-27: the wait card stacks 3 rows - wordmark / "Just a moment" /
    // area line - via flex-direction: column on .working-card.
    const CSS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/globals.css"), "utf8");
    const card = CSS.slice(CSS.indexOf(".working-card {"), CSS.indexOf(".working-dots"));
    assert.match(card, /flex-direction:\s*column;/);
    assert.match(card, /align-items:\s*center;/);
    assert.match(card, /text-align:\s*center;/);
    /* PM 2026-12-16: NOT inline next to the dropdown (it shifted the row's
       layout) - a blurred overlay instead. */
    assert.match(SRC, /className="working-overlay"/);
    const css = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/app/globals.css"), "utf8");
    assert.match(css, /@keyframes ally-dot/);
    assert.match(css, /\.working-dots i \{ font-style: normal; animation: ally-dot/);
    assert.match(css, /\.working-overlay \{[\s\S]*?backdrop-filter: blur\(1px\)/,
      "the screen gets only a barely-there blur while Ally works - the background stays visible");
    assert.match(css, /\.working-overlay \{[\s\S]*?pointer-events: none;/,
      "the controls underneath stay usable");
  });

  test("an empty server value never blanks a pick made in the control", () => {
    assert.match(SRC, /if \(current !== ""\) return current;/,
      "a non-empty server value wins the sync");
    assert.match(SRC, /if \(prev !== ""\) return prev;/,
      "the sync must keep a visible pick when the re-render lands on ''");
    assert.match(SRC, /return storedPick\(\)\?\.id \?\? "";/,
      "an empty server value with no visible pick restores the stored dropdown pick");
  });

  test("and a pick missing from a re-fetched list still gets its own option", () => {
    assert.match(SRC, /chosen !== "" && !areas\.some\(\(a\) => a\.id === chosen\)/,
      "a controlled select falls back to the first option when its value has no option - the snap-back");
  });

  test("'Where I am now' still clears the dropdown (PM 2026-12-14, reaffirmed 2026-12-16)", () => {
    const pos = SRC.slice(SRC.indexOf("getCurrentPosition"));
    assert.match(pos.slice(0, pos.indexOf("setSearchAreaFromPositionAction")), /setChosen\(""\)/,
      "the local pick is cleared when a position becomes the origin");
  });

  test("the store keeps the picked area across the re-render", async () => {
    /* Self-sufficient: the previous test reset the area cache with no
       fetcher, so this one installs its own list before looking an area up. */
    areas.resetAreasForTests("city-blr", []);
    areas.setAreaFetcherForTests(async () => [
      { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
    ]);
    await areas.getAreas();
    const a = areas.areaByName("Koramangala")!;
    assert.ok(a, "the injected area must be on the list");
    store.setSearchArea(a.id);
    assert.equal(store.selectedAreaId(), a.id);
    assert.equal(store.searchAreaId(), a.id);
  });
});

describe("a dropdown pick survives a stale landmark blur (PM 2026-12-16)", () => {
  test("the dropdown's onChange suppresses the landmark box's blur-submit", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
    assert.match(src, /suppressLandmarkBlur\.current = true;/,
      "picking an area must flag the imminent landmark blur");
    assert.match(src, /if \(suppressLandmarkBlur\.current\) \{\s*suppressLandmarkBlur\.current = false;\s*return;/,
      "and the blur handler must consume the flag instead of submitting");
  });

  test("an empty landmark clear does not clobber a dropdown pick", async () => {
    areas.resetAreasForTests("city-blr", []);
    areas.setAreaFetcherForTests(async () => [
      { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
    ]);
    store.resetStore();
    const acc = auth.createAccount({ email: "race@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(acc.token);
    store.setActingUser(acc.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    const a = areas.areaByName("Koramangala")!;
    store.setSearchArea(a.id);
    /* The stale blur-submit lands AFTER the area action: empty clear. */
    store.setSearchFromLandmark("", null);
    assert.equal(store.searchOrigin(), "area", "the pick keeps the origin");
    assert.equal(store.selectedAreaId(), a.id, "the dropdown keeps showing the picked area");
    assert.equal(store.searchAreaId(), a.id);
  });
});

describe("origin actions carry a sequence number - the last gesture wins (PM 2026-12-16, Nuna)", () => {
  test("a stale position/landmark action arriving after a dropdown pick is ignored", async () => {
    areas.resetAreasForTests("city-blr", []);
    areas.setAreaFetcherForTests(async () => [
      { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
      { osmId: 78, name: "Indiranagar", lat: 12.97, lng: 77.64 },
    ]);
    store.resetStore();
    const acc = auth.createAccount({ email: "seq@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(acc.token);
    store.setActingUser(acc.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    const a = areas.areaByName("Koramangala")!;
    const b = areas.areaByName("Indiranagar")!;
    /* The person taps "Where I am now" (seq 1, slow), then picks from the
       dropdown (seq 2). The position action lands LAST but is stale. */
    store.setSearchArea(a.id, 2);
    store.setSearchFromPosition(a.id, 1);
    assert.equal(store.searchOrigin(), "area", "the stale position action must not steal the origin");
    assert.equal(store.selectedAreaId(), a.id, "the dropdown keeps the picked area");
    /* A genuinely newer gesture still wins. */
    store.setSearchFromPosition(b.id, 3);
    assert.equal(store.searchOrigin(), "position");
    assert.equal(store.selectedAreaId(), "", "a position is not a dropdown pick");
    assert.equal(store.searchAreaId(), b.id);
    /* Stale landmark clear cannot clobber a pick either. */
    store.setSearchArea(a.id, 4);
    store.setSearchFromLandmark("", null, 3);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.selectedAreaId(), a.id);
  });
});

describe("a landmark that names no known area still curates, keyless (PM 2026-12-16, Iskcon Vijayawada)", () => {
  test("no-key geocoder resolves the landmark via Nominatim to the nearest area", async () => {
    const { setNominatimFetcherForTests } = await import("../../src/frontend/lib/nominatim.ts");
    const { setGeocodingClientForTests } = await import("../../src/frontend/lib/integrations/index.ts");
    const hadKey = process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    setGeocodingClientForTests(null); // -> notConfigured: byName, then Nominatim
    setNominatimFetcherForTests(async (q) => {
      assert.ok(q.includes("Iskcon"), "the landmark text reaches the geocoder");
      return { lat: 12.9316, lng: 77.6270, displayName: "ISKCON, Bengaluru" };
    });
    try {
      const r = await store.resolveLandmark("Iskcon Vijayawada");
      assert.ok(r.areaId, "the landmark must resolve to an area even without a Google key");
      assert.equal(store.searchAreaId, store.searchAreaId); // shape check
      store.setSearchFromLandmark("Iskcon Vijayawada", r.areaId);
      assert.equal(store.searchOrigin(), "landmark");
      assert.equal(store.selectedAreaId(), "", "the dropdown resets to not-selected (12-14, reaffirmed 12-16)");
      assert.equal(store.searchAreaId(), r.areaId, "curation runs on the landmark's area");
    } finally {
      setNominatimFetcherForTests(null);
      setGeocodingClientForTests(
        (await import("../../src/frontend/lib/integrations/index.ts")).seedBackedGeocodingStubForTests);
      if (hadKey !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = hadKey;
    }
  });
});

describe("the three 'where' rules, as one contract (PM 2026-12-16, restated)", () => {
  test("last action = landmark: dropdown and position reset, curation on the landmark's area", async () => {
    areas.resetAreasForTests("city-blr", []);
    areas.setAreaFetcherForTests(async () => [
      { osmId: 77, name: "Koramangala", lat: 12.93, lng: 77.62 },
      { osmId: 78, name: "Indiranagar", lat: 12.97, lng: 77.64 },
      { osmId: 79, name: "HSR Layout", lat: 12.91, lng: 77.64 },
    ]);
    store.resetStore();
    const acc = auth.createAccount({ email: "rules@example.in", password: "ally-demo-password", via: "email" });
    auth.confirmAccount(acc.token);
    store.setActingUser(acc.account.userId);
    await store.establishCity("Bengaluru");
    await areas.getAreas();
    const kora = areas.areaByName("Koramangala")!;
    const indira = areas.areaByName("Indiranagar")!;
    const hsr = areas.areaByName("HSR Layout")!;

    store.setSearchFromPosition(hsr.id, 1);
    store.setSearchFromLandmark("near Koramangala 5th block", kora.id, 2);
    assert.equal(store.searchOrigin(), "landmark");
    assert.equal(store.selectedAreaId(), "", "RULE: dropdown reset");
    assert.equal(store.searchAreaId(), kora.id, "RULE: curation on the landmark's area");
    assert.ok(store.currentUser().searchLandmark, "the landmark text is kept");

    /* RULE 1: last action = dropdown pick. Landmark resets, position resets,
       curation = the picked area, and the dropdown RETAINS the pick. */
    store.setSearchArea(indira.id, 3);
    assert.equal(store.searchOrigin(), "area");
    assert.equal(store.selectedAreaId(), indira.id, "RULE: dropdown value retained");
    assert.equal(store.searchAreaId(), indira.id, "RULE: curation on the dropdown's area");
    assert.equal(store.currentUser().searchLandmark, null, "RULE: landmark field reset");

    /* A stale earlier gesture arriving late must not win. */
    store.setSearchFromPosition(hsr.id, 1);
    assert.equal(store.searchOrigin(), "area", "stale position action ignored");
    assert.equal(store.selectedAreaId(), indira.id, "dropdown still shows the pick");

    /* RULE 3: last action = Where-I-am-now. Dropdown and landmark reset,
       curation on the resolved position area. */
    store.setSearchFromPosition(hsr.id, 4);
    assert.equal(store.searchOrigin(), "position");
    assert.equal(store.selectedAreaId(), "", "RULE: dropdown reset");
    assert.equal(store.currentUser().searchLandmark, null, "RULE: landmark reset");
    assert.equal(store.searchAreaId(), hsr.id, "RULE: curation on the geocoordinate-resolved area");
  });
});

describe("the gesture sequence survives remounts and reloads (PM 2026-12-16, Ainavolu)", () => {
  test("nextSeq is a module-level wall-clock counter, not component state", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
    assert.match(src, /let lastSeq = 0;\nfunction nextSeq\(\): number \{\s*lastSeq = Math\.max\(Date\.now\(\), lastSeq \+ 1\);/,
      "a component-scoped counter would reset on remount/reload and the fresh pick would be ignored as stale");
  });
});

describe("the dropdown pick survives remounts and reloads via sessionStorage (PM 2026-12-16)", () => {
  test("the pick is remembered on change and restored when the server sends none; landmark/position forget it", () => {
    const src = readFileSync(
      join(import.meta.dirname, "..", "..", "src/frontend/components/AreaSelect.tsx"), "utf8");
    assert.match(src, /const PICK_KEY = "ally:area-pick";/);
    assert.match(src, /rememberPick\(e\.target\.value, label\)/, "a dropdown pick is stored");
    assert.match(src, /return storedPick\(\)\?\.id \?\? "";/, "restored on mount when `current` is empty");
    assert.match(src, /if \(e\.target\.value\.trim\(\)\) forgetPick\(\);/, "a landmark submit forgets it");
    assert.match(src, /setChosen\(""\);\s*forgetPick\(\);/, "a position gesture forgets it");
  });
});

test("a dropdown pick is retained even when a re-render lands on an empty server value (PM: Devi nagar not retained)", async () => {
  /* store-level: the pick stays the selected area through stale gestures */
  store.setSearchFromLandmark("ISKON", "area-hsr", 1);
  store.setSearchArea("area-koramangala", 2);
  store.setSearchFromLandmark("", null, 1);   // stale empty blur
  store.setSearchFromPosition("area-yelahanka", 1); // stale position
  store.setSearchFromLandmark("", null, 3);   // empty clear, newer seq but origin already area
  assert.equal(store.searchOrigin(), "area");
  assert.equal(store.selectedAreaId(), "area-koramangala", "the dropdown pick survives every stale action");

  /* component-level: an empty server value falls back to the stored pick */
  const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "components", "AreaSelect.tsx"), "utf8");
  assert.match(src, /return storedPick\(\)\?\.id \?\? "";/, "empty current restores the sessionStorage pick");
});

describe("PM 2026-12-27: the landmark submit shows the same loading card, NEUTRAL (resolved area unknown until the server answers)", () => {
  test("the landmark form carries a NEUTRAL FetchingNote - never the previous area, never the landmark text", () => {
    const SRC2 = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "components", "AreaSelect.tsx"), "utf8");
    const forms = SRC2.split(/<form/).slice(1);
    const landmarkForm = forms.find((f) => f.includes("setSearchLandmarkAction"))!;
    assert.ok(landmarkForm, "landmark form exists");
    /* PM bug 2026-12-27: entering "test" showed "Preparing a recommendation
       for Abupur" - the stale pre-submit area. The landmark form is neutral. */
    assert.match(landmarkForm, /<FetchingNote areas=\{areas\} chosen=\{chosen\} neutral \/>/);
    assert.match(SRC2, /const name = neutral \? null : \(label \?\? areas\.find\(\(a\) => a\.id === chosen\)\?\.name \?\? "this area"\);/);
    assert.match(SRC2, /curationAreaName\?: string;/);
    /* the dropdown form still names the area being fetched for */
    const dropdownForm = forms.find((f) => f.includes("setSearchAreaAction"))!;
    assert.match(dropdownForm, /<FetchingNote areas=\{areas\} chosen=\{chosen\} \/>/);
  });
  test("home passes the resolved curation area (searchAreaId) as curationAreaName", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "home", "page.tsx"), "utf8");
    assert.match(PAGE, /curationAreaName=\{areas\.areaById\(searchAreaId\(\)\)\?\.name \?\? cityName \?\? ""\}/);
  });
});

describe("PM 2026-12-27: a failed landmark then a dropdown pick must stick (no wedge)", () => {
  test("an EMPTY landmark clear never touches a set area, whatever the origin", () => {
    const S = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const fn = S.slice(S.indexOf("export function setSearchFromLandmark"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /if \(t\.length === 0 && areaId === null && me\.searchAreaId\) \{\s*\n\s*me\.searchLandmark = null;\s*\n\s*return;/,
      "empty clear only clears the label - origin/area untouched even when origin is landmark");
  });
  test("homeRail bounds the whole build so a hung upstream cannot wedge /home in the loader", () => {
    const S = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.match(S, /const RAIL_BUILD_TIMEOUT_MS = 20_000;/);
    const fn = S.slice(S.indexOf("async function homeRail"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /Promise\.race\(\[\s*\n\s*build\(\),\s*\n\s*new Promise<Pick\[\]>\(\(resolve\) => setTimeout\(\(\) => resolve\(\[\]\), RAIL_BUILD_TIMEOUT_MS\)\)/);
  });
});

describe("PM 2026-12-27: events are actually fetched (schema.org extraction + home-area fallback)", () => {
  test("live events client reads result pages' JSON-LD Event markup, bounded and deduped", () => {
    const E = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/integrations/events.ts"), "utf8");
    assert.match(E, /async function eventsFromPage\(pageUrl: string, fallbackTitle: string\)/);
    assert.match(E, /application\\\/ld\\\+json/);
    assert.match(E, /types\.includes\("Event"\)/);
    assert.match(E, /AbortSignal\.timeout\(6000\)/);
    assert.match(E, /Promise\.allSettled\(results\.slice\(0, 6\)/);
    assert.match(E, /seen\.has\(e\.bookingUrl\)/);
  });
  test("eventsForHome falls back to the home area name when no area/landmark resolved", () => {
    const S = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    const fn = S.slice(S.indexOf("export async function eventsForHome"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /const whereFinal = where \|\| me\.homeAreaName \|\| "";/);
    /* PM 2026-12-27: 30 days, not 7 - "fetch relevant events which are
       happening 30 days from today's date". Declared once as
       EVENTS_LOOKAHEAD_DAYS so the three call sites and the empty-state
       copy cannot drift apart. */
    assert.match(body, /areaName: whereFinal, lookaheadDays: EVENTS_LOOKAHEAD_DAYS/);
  });
});

describe("PM 2026-12-27: Brave results are chosen/ranked by the user's profile and preferences", () => {
  /* PM 2026-12-27, SECOND PASS: the query must NOT carry the likes. This
     test pinned that it did, and that is what broke the chatbot - measured
     against the live Brave API with a real profile (likes: acting, dance):
       "...good acting classes in anand Anand Acting dance"
          -> #1 "Top Dance Classes For Bollywood in Anand"
       "...good acting classes in anand"
          -> #1 "Acting Schools in Anand | Acting Classes Anand"
     Her side interest pushed dance to the top of an acting question and
     Ally then had nothing it could honestly answer from. The RANKING half
     is right and stays pinned below; only the query injection is gone. */
  test("webSearch re-ranks by likes and demotes absolute-nos; the query is the question", async () => {
    const W = await import("../../src/frontend/lib/webSearch.ts");
    const ranked = W.rankResultsByProfile(
      [
        { title: "Cricket match tonight", url: "https://a.example", description: "IPL game", age: null },
        { title: "Vegan cafe guide", url: "https://b.example", description: "vegetarian food", age: null },
        { title: "Gambling tips", url: "https://c.example", description: "betting", age: null },
      ],
      ["vegetarian"],
      ["gambling"],
    );
    assert.equal(ranked[0].url, "https://b.example", "the like-matching result leads");
    assert.equal(ranked[ranked.length - 1].url, "https://c.example", "the absolute-no sinks to last");
    const SRC = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/webSearch.ts"), "utf8");
    const fn = SRC.slice(SRC.indexOf("export async function searchForCityQuestion"));
    const qLine = /const q = [^;]+;/.exec(fn.slice(0, fn.indexOf("\n}\n")));
    assert.ok(qLine, "the query construction must be findable");
    assert.doesNotMatch(qLine[0], /like/i,
      "the question asked is the question searched - interests order results, they do not change the query");
    assert.match(SRC, /count=\$\{prefs \? 20 : MAX_RESULTS\}/);
    assert.match(SRC, /rankResultsByProfile\(raw, prefs\?\.likes \?\? \[\], prefs\?\.absoluteNos \?\? \[\]\)\.slice\(0, MAX_RESULTS\)/);
  });
  test("the chatbot passes likes+absoluteNos into the search; events query carries prefs", () => {
    const S = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.match(S, /answerCityQuestion\(question, cityName, seed\.TODAY\(\), history, profileCtx, \{\s*\n\s*likes: \[\.\.\.me\.interests/);
    assert.match(S, /absoluteNos: p\.absoluteNos/);
    assert.match(S, /eventsClient\(\)\.search\(\{ areaName: whereFinal, lookaheadDays: EVENTS_LOOKAHEAD_DAYS, prefs: interestTags\(\) \}\)/);
    const E = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/integrations/events.ts"), "utf8");
    assert.match(E, /const likeQ = \(args\.prefs \?\? \[\]\)\.filter\(Boolean\)\.slice\(0, 3\)\.join\(" "\)/);
  });
});
