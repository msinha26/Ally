/* A review of the Settings, Profile, Reports and My Queries tabs
   (PM 2026-12-20). Four defects, three of them one bug wearing four hats.
 
   What was NOT wrong, and is pinned here so it stays that way: both pagers
   clamp the page against a shrinking list; the plan percentage guards its
   divisor; and Profile's gender / age-group rows read the ACTING user's own
   private attributes only - the owner's view of their own answer, which is
   the documented 2026-12-03 decision, not a leak. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const root = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const SETTINGS = read("app/(app)/settings/page.tsx");
const CONTROLS = read("app/(app)/me/Controls.tsx");
const QUESTIONS = read("app/(app)/chats/QuestionsList.tsx");
const PROFILE = read("app/(app)/profile/page.tsx");
const LEARNINGS = read("app/(app)/profile/LearningsList.tsx");
const REPORTS = read("app/(app)/reports/page.tsx");
const ACTIONS = read("lib/actions.ts");
const STORE = read("lib/store.ts");

describe("Settings: deleting an account takes more than one tap", () => {
  test("the form requires an explicit confirmation", () => {
    /* It was a bare submit button. One tap erased the account and
       everything in it - the most destructive action in the app, and the
       only one with no second step. */
    const form = /<form action=\{deleteAccountAction\}[\s\S]*?<\/form>/.exec(SETTINGS)?.[0] ?? "";
    assert.ok(form, "the delete form must be findable");
    assert.match(form, /name="confirm"/, "something must be ticked first");
    assert.match(form, /required/, "and the browser must block the submit without it");
  });

  test("and the server refuses without it, not just the browser", () => {
    const fn = /export async function deleteAccountAction[\s\S]*?\n\}/.exec(ACTIONS)?.[0] ?? "";
    assert.ok(fn, "the action must be findable");
    assert.match(fn, /formData/, "the action must read the confirmation");
    assert.ok(fn.indexOf('!== "yes"') < fn.indexOf("store.deleteAccount"),
      "the check must come before the deletion, not after");
  });
});

describe("Settings: the pending-dot sentence counts what there is", () => {
  test("it does not promise a number the code cannot produce", () => {
    /* settingsAlerts() counts three things - KYC, Gmail, Calendar - and the
       sentence said "once all four are done". */
    /* From the RETURN, not from the signature - the return-type annotation
       closes with a brace in column 1 and swallowed a lazy match. */
    const at = STORE.indexOf("export function settingsAlerts");
    assert.ok(at > 0, "settingsAlerts must be in the store");
    const alerts = STORE.slice(at, at + 800);
    const counted = (alerts.match(/\? 1 : 0/g) ?? []).length;
    assert.equal(counted, 3, "three things are counted");
    assert.ok(!/all four are done/.test(SETTINGS), "so the copy must not say four");
  });
});

describe("an optimistic control re-syncs when the server answers", () => {
  /* The card thumbs and the bookmark both learned this on 2026-12-16:
     hold the press locally so it lands instantly, then let the props
     correct it when the server truth arrives. These five did the first
     half and not the second, so a failed or diverging action left the
     control showing something the server does not have. */
  const resync = (src: string, dep: string) =>
    new RegExp(`useEffect\\(\\(\\) => \\{[\\s\\S]*?\\}, \\[${dep}\\]\\);`).test(src);

  test("Settings: the public-summary toggle", () => {
    assert.ok(resync(CONTROLS, "visible"), "setOn must follow the `visible` prop");
  });

  test("Settings: the helper toggle and the kinds it offers", () => {
    assert.ok(resync(CONTROLS, "stopped"), "setOn must follow `stopped`");
    assert.ok(resync(CONTROLS, "role"), "the company/questions boxes must follow `role`");
    assert.ok(resync(CONTROLS, "companyFor"), "who it is open to must follow `companyFor`");
  });

  test("My Queries: the thumb on a local's reply", () => {
    assert.ok(resync(QUESTIONS, "initial"), "the vote must follow the `initial` prop");
  });
});

describe("what was already right", () => {
  test("both pagers clamp against a list that shrinks under them", () => {
    for (const [name, src] of [["learnings", LEARNINGS], ["questions", QUESTIONS]] as const) {
      assert.match(src, /const current = Math\.min\(page, totalPages\);/,
        `the ${name} pager must clamp`);
      assert.match(src, /Math\.max\(1, Math\.ceil\(/, `the ${name} pager needs at least one page`);
    }
  });

  test("the plan percentage cannot divide by zero", () => {
    assert.match(REPORTS, /plan\.progress\.done \/ Math\.max\(1, plan\.progress\.total\)/);
  });

  test("Profile shows the owner their OWN private attributes, nobody else's", () => {
    assert.match(PROFILE, /m\.privateAttributes\.gender/, "the owner's own view");
    assert.match(STORE, /const priv = db\(\)\.privateAttributes\.find\(\(x\) => x\.userId === me\.id\)/,
      "meView may only ever read the acting user's row");
  });

  test("the rhythm week parameter is bounded at the API, and an unparseable one is zero (PM 2026-12-24: arrows fetch, they do not navigate)", () => {
    const ROUTE = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "rhythm", "week", "route.ts"), "utf8");
    assert.match(ROUTE, /Math\.max\(0, Math\.min\(520, Math\.floor\(raw\)\)\)/);
  });
});

/* Plan, Rhythm and Bookmarks, reviewed the same way. One defect (the
   bookmark note, pinned in bookmark-roundtrip.test.ts); the rest of what
   usually breaks in these three was already right, and is held here. */
describe("Plan, Rhythm and Bookmarks: the things that usually break", () => {
  const PLAN_SECTION = read("app/(app)/plan/PlanSection.tsx");
  const RHYTHM = read("app/(app)/rhythm/page.tsx");
  const BOOKMARKS = read("app/(app)/bookmarks/BookmarksList.tsx");
  const PROGRESS = read("components/RhythmProgress.tsx");

  test("every list row is keyed by its own id, never by its position", () => {
    /* An index key makes React reuse one row's component for another's
       data - which on these screens means an open edit form filling with
       the wrong slot, or the wrong bookmark's note. */
    assert.match(PLAN_SECTION, /<PlanStepRow key=\{s\.id\}/);
    /* An <article> since 2026-12-21 - still keyed by the item's own id. */
    assert.match(PLAN_SECTION, /<article key=\{i\.id\}/);
    assert.match(RHYTHM, /<SlotCard key=\{s\.id\}/);
    assert.match(BOOKMARKS, /<BookmarkCard key=\{item\.pickId\} item=\{item\} \/>/);
    assert.match(PROGRESS, /key=\{d\.date\}/);
  });

  test("the rhythm week is built at midday, so a DST shift cannot move a day", () => {
    /* setDate() on a midnight date lands on the previous day wherever the
       clock jumps; noon has twelve hours of slack either way. */
    const fn = /export function rhythmDays[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.ok(fn, "rhythmDays must be findable");
    assert.ok(fn.indexOf("setHours(12, 0, 0, 0)") < fn.indexOf("d.setDate("),
      "the hour must be pinned before the date is moved");
  });

  test("a slot only appears on days that existed after it was made", () => {
    const fn = /export function rhythmDays[\s\S]*?\n\}/.exec(STORE)?.[0] ?? "";
    assert.match(fn, /dateKey\(new Date\(s\.createdAt\)\) <= key/,
      "otherwise a new slot back-fills weeks it was never in");
  });
});
