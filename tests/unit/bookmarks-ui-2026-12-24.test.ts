/* PM 2026-12-24 batch: bookmark/profile UI fixes. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src/frontend");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("save buttons look like the black Edit button", () => {
  test("profile Save uses btn-slim-dark (black, white text) like Edit", () => {
    const f = read("app/(app)/profile/PrivateSummaryForm.tsx");
    assert.match(f, /<button type="submit" className="btn2 btn-slim-dark"[\s\S]*?>\s*Save/,
      "profile Save is btn-slim-dark");
  });
  test("bookmark note Save uses btn-slim-dark too", () => {
    const f = read("app/(app)/bookmarks/BookmarkNote.tsx");
    assert.match(f, /<button type="submit" className="btn2 btn-slim-dark"[\s\S]*?>\s*Save/,
      "bookmark Save is btn-slim-dark");
  });
  test("btn-slim-dark is black with white text", () => {
    const css = read("app/globals.css");
    const block = css.slice(css.indexOf(".btn-slim-dark,"));
    assert.match(block, /background: var\(--st-ink\)/, "black background");
    assert.match(block, /color: #ffffff/, "white text");
  });
});

describe("bookmark note collapse behaviour", () => {
  const f = read("app/(app)/bookmarks/BookmarkNote.tsx");
  test("the Note pin toggles the textbox open AND closed (collapse option)", () => {
    assert.match(f, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/, "the pin toggles");
    assert.match(f, /aria-label=\{open \? "Hide the note" : "Note"\}/, "collapse is labelled");
  });
  test("after a successful save the textbox collapses and the note shows", () => {
    assert.match(f, /useActionState\(/, "save goes through useActionState, not a blind submit");
/* PM 2026-12-27: the reducer returned the CONSTANT "saved", and React
       bails out of a re-render when the next state is Object.is-equal to
       the current - so the first save collapsed the box and every save
       after it did not. A count changes every time. The intent pinned
       here is unchanged: collapse only AFTER the action returned. */
    assert.match(f, /if \(saveCount > 0\) setOpen\(false\);/,
      "collapse happens only AFTER the server action returned");
    assert.match(f, /\{!open && note && \(/, "the saved note renders as plain text when closed");
  });
});

describe("unbookmark from the bookmarks screen (PM items 5-6)", () => {
  const list = read("app/(app)/bookmarks/BookmarksList.tsx");
  const store = read("lib/store.ts");
  const actions = read("lib/actions.ts");
  const trust = read("components/Trust.tsx");
  test("the bookmark card posts action=unsave with the pickId", () => {
    assert.match(list, /name="action" value="unsave"/, "unsave action posted");
    assert.match(list, /name="pickId" value=\{item\.pickId\}/, "with the pick id");
  });
  test("unsave removes the pick from savedPickIds and clears pk.saved in-store", () => {
    assert.match(store, /db\(\)\.savedPickIds = db\(\)\.savedPickIds\.filter\(\(x\) => x !== pickId\)/);
    assert.match(store, /if \(action === "unsave"\) \{[\s\S]*?pk\.saved = false;/);
  });
  test("unsave is persisted to the database (saved_picks row deleted)", () => {
    const persist = read("lib/persist.ts");
    assert.match(store, /if \(action === "unsave"\) await persist\.persistUnsavedPick\(uid, effId\)/);
    assert.match(persist, /sbDelete\(\s*"saved_picks"/, "the saved_picks row is deleted in Supabase");
  });
  test("the curation card's icon flips with saved state, so unbookmarking resets it there too", () => {
    assert.match(trust, /name="action" value=\{saved \? "unsave" : "save"\}/);
    assert.match(trust, /useEffect\(\(\) => \{ setOn\(saved\); \}, \[saved\]\)/, "icon re-syncs from server state");
  });
  test("feedbackAction revalidates home (curation) and the back page (bookmarks) after awaiting the mirror", () => {
    assert.match(actions, /await persist\.mirrorIdle\(\);/, "the write queue is drained first");
    assert.match(actions, /revalidatePath\("\/home"\)/, "curation page refreshed");
    assert.match(actions, /if \(back\) revalidatePath\(back\)/, "bookmarks page refreshed");
  });
});

describe("reports shows the weekly rhythm report graphically again", () => {
  const page = read("app/(app)/reports/page.tsx");
  test("Reports shows ONLY the graph card (RhythmCharts); the week-strip card (RhythmProgress) is removed (PM 2026-12-24)", () => {
    assert.match(page, /<RhythmCharts \{\.\.\.rhythmProgress\(\)\} \/>/);
    assert.ok(!/<RhythmProgress/.test(page.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")), "the strip card is gone");
    assert.match(page, /Weekly rhythm/, "the section is labelled");
  });
});

test("the Why-KYC popup has ONE heading - 'Why Ally asks for your ID' is removed (PM 2026-12-24)", () => {
  const f = read("components/WhyKycPopup.tsx");
  assert.ok(f.includes("Why Ally requires KYC"), "the single heading stays");
  assert.ok(!f.includes("Why Ally asks for your ID"), "the duplicate heading is gone");
  assert.ok(f.includes("Ally connects you with people"), "the body copy under it stays");
});

test("the KYC screen's back link returns to Settings (PM 2026-12-24: KYC is reached from Settings)", () => {
  const f = read("app/verify/page.tsx");
  assert.match(f, /<Link href="\/settings" className="back">← Settings<\/Link>/);
  assert.ok(!/href="\/home" className="back"/.test(f), "no back-to-Home on the KYC screen");
});

test("the map view is removed from the UI, backend intact (PM 2026-12-24)", () => {
  const ask = read("app/(app)/ask/page.tsx");
  const board = read("app/(app)/requests/[requestId]/people/PeopleBoard.tsx");
  const finder = read("app/(app)/requests/[requestId]/people/RadiusFinder.tsx");
  const stripped = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.ok(!/<YourPinMap/.test(stripped(ask)), "no YourPinMap on the ask screen");
  assert.ok(!/<AreaMap/.test(stripped(board)), "no AreaMap on the people board");
  assert.ok(!/<AreaMap/.test(stripped(finder)), "no AreaMap on the radius finder");
  /* backend intact */
  assert.ok(read("components/GoogleAreaMap.tsx").length > 100, "GoogleAreaMap component kept");
  assert.ok(read("app/(app)/requests/[requestId]/people/AreaMap.tsx").length > 100, "AreaMap component kept");
  assert.ok(read("app/(app)/requests/[requestId]/people/YourPinMap.tsx").length > 100, "YourPinMap component kept");
  assert.ok(read("lib/map.ts").includes("export function mapPinFor"), "lib/map.ts backend kept");
});
