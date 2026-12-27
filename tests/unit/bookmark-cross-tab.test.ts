/* PM 2026-12-25 (constitutional: cross-tab switching must never lose data):
   a bookmark pressed after returning to Home on a cold lambda never reached
   saved_picks - the upsert 400'd on the picks(id) FK when the parent row had
   not landed, and the bookmark ledger was never hydrated on a cold lambda,
   so the icon and the bookmark screen disagreed across tabs.
   Also pinned: the bookmark note has a Save option and collapses after saving,
   and the bookmark-page icon unbookmarks (DB row deleted, stays unbookmarked).
   Run: node --test tests/unit/bookmark-cross-tab.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const SUPABASE = read("src/frontend/lib/supabase.ts");
const PERSIST = read("src/frontend/lib/persist.ts");
const STORE = read("src/frontend/lib/store.ts");
const ACTIONS = read("src/frontend/lib/actions.ts");
const NOTE = read("src/frontend/app/(app)/bookmarks/BookmarkNote.tsx");
const LIST = read("src/frontend/app/(app)/bookmarks/BookmarksList.tsx");

describe("FK parents are ensured before the saved_picks write", () => {
  test("sbUpsertIgnoreStrict exists: ON CONFLICT DO NOTHING and throws on failure", () => {
    assert.match(SUPABASE, /export async function sbUpsertIgnoreStrict\(/);
    const fn = SUPABASE.slice(SUPABASE.indexOf("export async function sbUpsertIgnoreStrict"));
    assert.match(fn, /resolution=ignore-duplicates/);
    assert.match(fn, /if \(!res\.ok\) \{[\s\S]*?throw new Error/);
  });
  test("persist.ensureBookmarkParentsStrict upserts users/requests/picks with ignore-duplicates", () => {
    const fn = PERSIST.slice(PERSIST.indexOf("export async function ensureBookmarkParentsStrict"));
    assert.match(fn, /sbUpsertIgnoreStrict\("users"/);
    assert.match(fn, /sbUpsertIgnoreStrict\("requests"/);
    assert.match(fn, /sbUpsertIgnoreStrict\("picks"/);
    assert.match(fn, /requestIdOfPick\(pickId\)/);
  });
  test("feedbackAction ensures parents BEFORE the saved_picks strict upsert, and waits 8s on the mirror", () => {
    const branch = ACTIONS.slice(ACTIONS.indexOf('if (action === "save" || action === "unsave")'));
    assert.match(ACTIONS, /await persist\.mirrorIdle\(8_000\)/);
    assert.ok(
      branch.indexOf("await ensureBookmarkParentsStrict(") > -1
      && branch.indexOf("await ensureBookmarkParentsStrict(") < branch.indexOf("await persistSavedPickRowStrict("),
      "ensureBookmarkParentsStrict must run before persistSavedPickRowStrict",
    );
  });
});

describe("cold-lambda hydration restores the bookmark ledger", () => {
  const hyd = STORE.slice(STORE.indexOf("export async function hydrateUserContent"));
  test("hydrateUserContent reads saved_picks strictly (retried)", () => {
    assert.match(hyd, /persist\.fetchSavedPicksFromDbStrict\(userId\)/);
  });
  test("saved_picks rows merge into savedPickIds + savedSnapshots + a save feedback row", () => {
    assert.match(hyd, /d\.savedPickIds\.push\(row\.pickId\)/);
    assert.match(hyd, /d\.savedSnapshots\.push\(\{\s*\n\s*pickId: row\.pickId/);
    assert.match(hyd, /action: "save"/);
  });
  test("an in-process unsave is never revived by the database row", () => {
    assert.match(hyd, /if \(newest && newest\.action === "unsave"\) continue;/);
  });
});

describe("bookmark screen UI contract", () => {
  test("the note textbox has a Save button and collapses after a successful save", () => {
    assert.match(NOTE, /<button type="submit"[^>]*>\s*Save\s*<\/button>/);
/* PM 2026-12-27: the reducer returned the CONSTANT "saved", and React
       bails out of a re-render when the next state is Object.is-equal to
       the current - so the first save collapsed the box and every save
       after it did not. A count changes every time. The intent pinned
       here is unchanged: collapse only AFTER the action returned. */
    assert.match(NOTE, /if \(saveCount > 0\) setOpen\(false\)/);
    assert.match(NOTE, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/);
  });
  test("the bookmark icon in the bookmark list posts unsave with the pick id", () => {
    assert.match(LIST, /name="action" value="unsave"/);
    assert.match(LIST, /name="pickId" value=\{item\.pickId\}/);
    assert.match(LIST, /name="back" value="\/bookmarks"/);
  });
});

describe("PM 2026-12-26: saved_picks carries place_id so cold-lambda matching works by PLACE", () => {
  const SCHEMA2 = read("supabase/schema.sql");
  const PERSIST2 = read("src/frontend/lib/persist.ts");
  const STORE2 = read("src/frontend/lib/store.ts");
  const ACTIONS2 = read("src/frontend/lib/actions.ts");
  test("schema adds saved_picks.place_id", () => {
    assert.ok(SCHEMA2.includes("saved_picks add column if not exists place_id text"));
  });
  test("the strict write stores place_id and the strict read returns it", () => {
    assert.match(PERSIST2, /place_id: placeId \?\? null/);
    assert.match(PERSIST2, /select=created_at,app_key,place_id,picks\(name,reason\)/);
    assert.match(PERSIST2, /placeId: typeof r\.place_id === "string" \? r\.place_id : null/);
  });
  test("feedbackAction passes the pick's placeId into the saved_picks row", () => {
    assert.match(ACTIONS2, /persistSavedPickRowStrict\(me\.id, pickId, at, pk\?\.placeId \?\? null, \{\s*\n\s*distanceM: pk\?\.distanceM \?\? null/);
  });
  test("hydration keeps the place id on snapshots, feedback rows and merged bookmark rows", () => {
    assert.match(STORE2, /savedSnapshots\.push\(\{\s*\n\s*pickId: row\.pickId, placeId: row\.placeId \?\? null/);
    assert.match(STORE2, /action: "save", reason: null, at: row\.at \}\)/);
    assert.match(STORE2, /placeId: existing\?\.placeId \?\? d\.placeId \?\? null/);
  });
});

describe("PM 2026-12-26: note box always shows Save AND Cancel; source persists with picks", () => {
  test("BookmarkNote renders both Save and Cancel whenever the box is open", () => {
    const NOTE2 = read("src/frontend/app/(app)/bookmarks/BookmarkNote.tsx");
    const form = NOTE2.slice(NOTE2.indexOf("{open && ("));
    assert.match(form, /<button type="submit"[^>]*>\s*Save\s*<\/button>/);
    assert.match(form, /<button\s+type="button"[\s\S]*?onClick=\{\(\) => setOpen\(false\)\}[\s\S]*?>\s*Cancel\s*<\/button>/);
  });
  test("picks persist their source jsonb and hydration uses it (same popup on bookmarks)", () => {
    const SCHEMA3 = read("supabase/schema.sql");
    const PERSIST3 = read("src/frontend/lib/persist.ts");
    const STORE3 = read("src/frontend/lib/store.ts");
    assert.ok(SCHEMA3.includes("picks add column if not exists source jsonb"));
    assert.match(PERSIST3, /source: p\.source \? JSON\.stringify\(p\.source\) : null/);
    assert.match(PERSIST3, /select=app_key,request_id,rank,name,reason,place_id,source/);
    assert.match(STORE3, /source: \(p\.source as Pick\["source"\]\) \?\?/);
  });
});

describe("PM 2026-12-26: search scope hydrates so the home curation does not change on return", () => {
  test("search_events persist the gesture seq and schema has the column", () => {
    const SCHEMA = read("supabase/schema.sql");
    const PERSIST = read("src/frontend/lib/persist.ts");
    /* 2026-12-27: BIGINT, not integer. nextSeq() is wall-clock based (so a
       remount cannot re-issue a number the server has already passed) and
       Date.now() is ~1.77e12 - three orders of magnitude past int4's
       2147483647. Every insert answered
         400 {"code":"22003","message":"value \"1766...\" is out of range
              for type integer"}
       and the mirror swallowed it, so NO "where" gesture was ever stored
       and cold lambdas restored no search scope at all. The column must be
       wide enough for what nextSeq() actually produces. */
    assert.ok(SCHEMA.includes("search_events add column if not exists seq bigint"),
      "seq holds a wall-clock sequence number - int4 cannot");
    assert.ok(SCHEMA.includes("alter column seq type bigint"),
      "and existing databases are widened, not just new ones");
    assert.ok(!/seq integer/.test(SCHEMA), "the int4 declaration must be gone");
    assert.match(PERSIST, /export async function fetchLatestSearchEventStrict\(userId: string\)/);
    assert.match(PERSIST, /select=origin,area_id,landmark,seq&user_id=eq\./);
    assert.match(PERSIST, /seq: seq \?\? null,/);
    const STORE = read("src/frontend/lib/store.ts");
    assert.equal((STORE.match(/nowIso\(\), me\.searchSeq\)\)\;/g) ?? []).length, 3);
  });
  test("hydrateUserContent restores origin/area/landmark/seq when the in-memory scope is empty", () => {
    const STORE = read("src/frontend/lib/store.ts");
    assert.match(STORE, /fetchLatestSearchEventStrict\(userId\)/);
    assert.match(STORE, /if \(meScope && latestSearch && !meScope\.searchAreaId && !meScope\.searchLandmark\) \{/);
    assert.match(STORE, /meScope\.searchSeq = latestSearch\.seq \?\? \(meScope\.searchSeq \?\? 0\);/);
  });
});

describe("PM 2026-12-26: bookmark-screen hover text and note-button heights", () => {
  test("the bookmark icon's hover text is 'Bookmarked. Tap to unbookmark', never 'Save'", () => {
    const LIST = read("src/frontend/app/(app)/bookmarks/BookmarksList.tsx");
    assert.match(LIST, /title="Bookmarked\. Tap to unbookmark"/);
    assert.match(LIST, /aria-label=\{`Bookmarked\. Tap to unbookmark \$\{item\.name\}`\}/);
    assert.ok(!/title="Save"/.test(LIST) && !/aria-label=\{`Save /.test(LIST), "no 'Save' hover text left on the bookmark screen");
  });
  test("PM 2026-12-26: Cancel under notes is the same 44px height as Save (the KYC height)", () => {
    const NOTE = read("src/frontend/app/(app)/bookmarks/BookmarkNote.tsx");
    const cancel = NOTE.match(/<button\s+type="button"[\s\S]*?style=\{\{[^}]*\}\}[\s\S]*?>\s*Cancel\s*<\/button>/);
    assert.ok(cancel);
    assert.ok(!/minHeight: 38|height: 38/.test(cancel[0]), "no 38px override - Cancel is plain .btn2 (44px)");
    const CSS = read("src/frontend/app/globals.css");
    assert.match(CSS, /\.btn2 \{\s*min-height: 44px;/);
    assert.match(CSS, /\.btn \{[\s\S]*?min-height: 44px;/);
    assert.match(CSS, /\.st-btn \{[\s\S]*?height: 44px;/);
  });
});

describe("PM 2026-12-26: source popup keeps its fields on hydrated (legacy) picks", () => {
  test("a null picks.source hydrates to a source built from the pick row, never the empty stub", () => {
    const STORE = read("src/frontend/lib/store.ts");
    const block = STORE.slice(STORE.indexOf("a legacy pick row"));
    assert.match(block, /confidenceReason: p\.reason \|\| "Curated for you from live city data"/);
    assert.match(block, /whyRecommended: personalisationLine\(p\.name\) \?\? \(p\.reason \|\| null\)/);
    assert.match(block, /query_place_id=\$\{p\.placeId\}/);
    assert.ok(!/name: "Curation", date: "", confidence: "high", confidenceReason: "", openUrl: ""/.test(block));
  });
  test("PM 2026-12-27: the plan ADD button is BLACK (accent bg, white text), no '+', at the KYC 44px height", () => {
    const CSS = read("src/frontend/app/globals.css");
    const block = CSS.slice(CSS.indexOf(".pl-add {"));
    assert.match(block, /min-height: 44px;[^}]*background: var\(--accent\);/);
    assert.match(block, /color: var\(--accent-ink\);/);
    assert.match(block, /border: none;/);
    assert.match(block, /border-radius: var\(--r-control\);/);
    const SEC = read("src/frontend/app/(app)/plan/PlanSection.tsx");
    assert.match(SEC, /className="pl-add" aria-label=\{`Add a task to \$\{label\}`\}>\s*ADD\s*<\/button>/);
    assert.ok(!/<span aria-hidden="true">\+<\/span>/.test(SEC), "the '+' sign is gone");
  });
});

describe("PM 2026-12-26: hydrated curation shows the real distance/travel, not 0 m", () => {
  test("picks persist and hydrate distance_m / travel_time_s / travel_mode", () => {
    const SCHEMA = read("supabase/schema.sql");
    const PERSIST = read("src/frontend/lib/persist.ts");
    const STORE = read("src/frontend/lib/store.ts");
    assert.match(SCHEMA, /picks add column if not exists distance_m integer/);
    assert.match(SCHEMA, /picks add column if not exists travel_time_s integer/);
    assert.match(SCHEMA, /picks add column if not exists travel_mode text/);
    assert.match(PERSIST, /distance_m: typeof p\.distanceM === "number" \? Math\.round\(p\.distanceM\) : null/);
    assert.match(PERSIST, /select=app_key,request_id,rank,name,reason,place_id,source,distance_m,travel_time_s,travel_mode/);
    assert.match(PERSIST, /distanceM: r\.distance_m == null \? null : Number\(r\.distance_m\)/);
    const hyd = STORE.slice(STORE.indexOf("picksByRequest"), STORE.indexOf("for (const r of hydratedRequests)"));
    assert.match(hyd, /distanceM: p\.distanceM \?\? 0,/);
    assert.ok(!/distanceM: 0, travelTimeS: null, travelMode: null,/.test(hyd), "the hydration no longer hardcodes 0 m");
  });
});

describe("PM 2026-12-27: unbookmarking from the bookmark screen shows the 3-row working card", () => {
  test("the unsave form carries a SavingNote with the removal text", () => {
    const B = read("src/frontend/app/(app)/bookmarks/BookmarksList.tsx");
    const form = B.slice(B.indexOf('name="action" value="unsave"') - 400, B.indexOf('name="back" value="/bookmarks"'));
    assert.match(form, /<SavingNote heading="We are removing the bookmarked item\."/);
    assert.match(B, /import \{ SavingNote \} from "@\/components\/SavingNote";/);
  });
  test("SavingNote is prop-driven and renders the animated wordmark + heading + sub rows", () => {
    const N = read("src/frontend/components/SavingNote.tsx");
    assert.match(N, /heading = "Please wait, your updates are getting saved…"/);
    assert.match(N, /ally-loader-logo ally-loader-logo-sm/);
    assert.match(N, /<strong className="ally-loader-h">\{heading\}<\/strong>/);
    assert.match(N, /useFormStatus/);
  });
});

describe("PM 2026-12-27: a bookmarked item stays visible in the home rails after returning (no refresh needed)", () => {
  test("withSavedPicks appends saved places missing from the rail, marked saved, with saved-time distance", () => {
    const S = read("src/frontend/lib/store.ts");
    const fn = S.slice(S.indexOf("export function withSavedPicks"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /!isSavedPlace\(s2\.placeId\) \|\| inRail\.has\(s2\.placeId\)/);
    assert.match(body, /saved: true/);
    assert.match(body, /distanceM: s2\.distanceM \?\? 0, travelTimeS: s2\.travelTimeS \?\? null/);
  });
  test("home page runs both rails through withSavedPicks", () => {
    const H = read("src/frontend/app/(app)/home/page.tsx");
    assert.match(H, /const basics = withSavedPicks\(await safeRail\(essentials\(\)/);
    /* 2026-12-27: the For You call is multi-line now - it is passed the
       places Essentials already shows, so a bookmarked place that lives on
       Essentials is not appended here as well ("essentials and
       non-essentials cannot display the same overlapping curation item").
       Both rails still go through withSavedPicks, which is what this test
       is for: a bookmark may move between rails, never disappear. */
    assert.match(H, /const picks = withSavedPicks\(\s*\n?\s*await safeRail\(forYou\(\)/);
    assert.match(H, /shownOnBasics,/, "and For You is told what Essentials took");
  });
  test("bookmarks page is force-dynamic (fresh render, no refresh needed)", () => {
    const B = read("src/frontend/app/(app)/bookmarks/page.tsx");
    assert.match(B, /export const dynamic = "force-dynamic";/);
  });

  /* PM 2026-12-27: "bookmark a curation item, tap the Bookmarks tab - it is
     not there. Refresh the browser and it appears."

     force-dynamic above is NOT enough, and that is the trap: it governs the
     SERVER render only. The CLIENT router cache is a separate thing, and
     next.config sets staleTimes.dynamic = 30 on purpose (PM 2026-12-24, so
     tab taps paint immediately from the nav link's prefetch). So tapping the
     tab within 30s replays the payload prefetched BEFORE the bookmark was
     pressed. A browser refresh bypasses that cache entirely, which is
     exactly why refreshing "fixed" it.

     The write must therefore invalidate /bookmarks explicitly - revalidatePath
     is what drops the client cache entry for a route. */
  test("pressing bookmark invalidates the Bookmarks route, not just Home", () => {
    const A = read("src/frontend/lib/actions.ts");
    const fn = A.slice(A.indexOf("export async function feedbackAction"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    assert.match(body, /revalidatePath\("\/bookmarks"\)/,
      "a saved pick must invalidate /bookmarks or the tab serves its prefetched payload");
  });
});
