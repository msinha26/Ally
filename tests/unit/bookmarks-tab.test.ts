/* PM 2026-12-16: Rhythm and Bookmarks are separate tabs. The Bookmarks
   tab lists what was bookmarked on curation (never added here), shows the
   bookmarked date, an editable note, and a bookmark-icon delete that also
   resets the icon on the curation card (place-keyed). */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import {
  setPlacesClientForTests, seedBackedPlacesStubForTests,
  setGeocodingClientForTests, seedBackedGeocodingStubForTests,
  setEventsClientForTests, seedBackedEventsStubForTests,
} from "../../src/frontend/lib/integrations/index.ts";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const BM = readFileSync(join(F, "app", "(app)", "bookmarks", "page.tsx"), "utf8");
const NOTE = readFileSync(join(F, "app", "(app)", "bookmarks", "BookmarkNote.tsx"), "utf8");
const LIST = readFileSync(join(F, "app", "(app)", "bookmarks", "BookmarksList.tsx"), "utf8");
const NAV = readFileSync(join(F, "components", "Nav.tsx"), "utf8");

setPlacesClientForTests(seedBackedPlacesStubForTests);
setGeocodingClientForTests(seedBackedGeocodingStubForTests);
setEventsClientForTests(seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

beforeEach(async () => {
  store.resetStore();
  const r = auth.createAccount({ email: "bm@example.in", password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

describe("the Bookmarks tab UI", () => {
  test("separate nav tabs; empty state always present; no add-bookmark control", () => {
    assert.match(NAV, /label: "Rhythm", href: "\/rhythm"/);
    assert.match(NAV, /label: "Bookmarks", href: "\/bookmarks"/);
    assert.match(BM, /No bookmarks yet/);
    assert.ok(!/action="save"/.test(BM), "no way to ADD a bookmark here - curation only");
    assert.match(LIST, /name="action" value="unsave"/, "delete is the unsave toggle");
    assert.match(LIST, /Bookmarked on/, "bookmarked date is shown");
    assert.match(BM, /<BookmarksList items=/, "the list is the paginated client component");
    assert.match(LIST, /title="Save"/, "hover reads Save (PM 2026-12-18)");
  });
});

describe("bookmark note, date, and delete-resets-icon", () => {
  test("note saved per place with a timestamp; unsave clears the place-keyed bookmark", async () => {
    const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
    const pick = request.picks[0];
    store.recordFeedback(pick.id, "save", null);
    assert.ok(store.isSavedPick(pick.id));
    store.recordFeedback(pick.id, "note", "great for Sunday mornings");
    assert.equal(store.savedPickNote(pick.placeId!), "great for Sunday mornings");
    assert.ok(store.savedPickAt(pick.placeId!), "bookmarked-at recorded");
    /* delete from the bookmarks tab = unsave; the curation icon resets because it is place-keyed */
    store.recordFeedback(pick.id, "unsave", null);
    assert.ok(!store.isSavedPick(pick.id));
    assert.ok(!store.savedPicks().some((p) => p.placeId === pick.placeId), "gone from the bookmarks list");
  });
});

describe("the bookmark card layout", () => {
  test("reason under the title, divider, then distance + travel, then Source + bookmarked date", () => {
    assert.match(LIST, /\{pick\.reason\}/, "the curation reason is the card's own line");
    assert.match(LIST, /borderTop: "1px solid var\(--border\)"/, "a divider separates the reason from the facts");
    assert.match(LIST, /formatDistance\(pick\.distanceM\)/, "distance on the facts line");
    assert.match(LIST, /formatTravel\(pick\.travelTimeS, pick\.travelMode, pick\.travelTimeEstimated\)/, "travel time beside the distance");
    assert.match(LIST, /<SourceLink source=\{pick\.source\} \/>[\s\S]*?Bookmarked on/, "Source and the bookmarked date share one row");
  });

  test("the note is a pin toggle: textbox with Save appears on click only", () => {
    assert.match(NOTE, /"use client"/);
    assert.match(NOTE, /aria-label=\{open \? "Hide the note" : "Note"\}/, "pin button says Note");
    assert.match(NOTE, /aria-expanded=\{open\}/);
    assert.match(NOTE, /\{open && \([\s\S]*?<textarea[\s\S]*?name="reason"[\s\S]*?\)\}/, "the textbox renders only when the pin is clicked");
    assert.match(NOTE, /name="action" value="note"/, "saving posts the same note action");
    assert.match(NOTE, />\s*Save\s*</, "the textbox has a Save option");
  });
});

describe("the bookmark list paginates after five, newest first", () => {
  test("five to a page with the shared pager control", () => {
    assert.match(LIST, /export const BOOKMARKS_PAGE = 5;/);
    assert.match(LIST, /className="pager"/);
    assert.match(LIST, /aria-label="Previous page"/);
    assert.match(LIST, /aria-label="Next page"/);
    assert.match(LIST, /aria-label=\{`Page \$\{n\}`\}/);
    assert.match(LIST, /aria-current=\{n === current \? "page" : undefined\}/);
    assert.match(LIST, /const totalPages = Math\.max\(1, Math\.ceil\(items\.length \/ BOOKMARKS_PAGE\)\)/);
    assert.match(LIST, /const current = Math\.min\(page, totalPages\)/, "the page is clamped when the list shrinks");
    assert.match(LIST, /\{totalPages > 1 && \(/, "the pager appears only past one page");
  });

  test("newest bookmark first - the store sorts by the save timestamp", async () => {
    const { request } = await store.createRequest({ questionText: "another cafe", arriveAtMinutes: 11 * 60 });
    const p1 = request.picks[0];
    const p2 = request.picks[1];
    store.recordFeedback(p1.id, "save", null);
    store.recordFeedback(p2.id, "save", null);
    const rows = await store.bookmarkRows();
    /* newest first = the rows ordered by their save timestamp, descending */
    const byNewest = [...rows].sort((a, b) => b.at.localeCompare(a.at));
    assert.deepEqual(rows.map((r) => r.pickId), byNewest.map((r) => r.pickId),
      "rows are ordered newest-bookmark-first");
    assert.ok(rows.every((r) => r.at !== ""), "every row carries its bookmark timestamp");
  });
});

describe("PM 2026-12-23: a bookmark shows the place's own name, never a raw id", () => {
  test("the bookmarks page resolves the name from the place record when the stored name is an id", () => {
    const PAGE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "bookmarks", "page.tsx"), "utf8");
    assert.match(PAGE, /looksLikeId/);
    assert.match(PAGE, /\/\^\(pk-|ChIJ\)\/i\.test\(pk\.name\)/);
    assert.match(PAGE, /placeDetail\(placeId\)/);
    assert.match(PAGE, /detail\?\.name \?\? pk\.name/);
    assert.match(LIST, /categories: string\[\]/, "the card carries the place's categories");
  });

  test("the card renders the category line with the reason, like the curation card", () => {
    assert.match(LIST, /item\.categories\.slice\(0, 2\)\.join\(" · "\)/);
  });
});
