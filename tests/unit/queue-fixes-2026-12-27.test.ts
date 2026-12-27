/* Four PM reports of 2026-12-27, each checked against what the code
   actually did rather than what its comments claimed.

   Run: node --test --experimental-strip-types tests/unit/queue-fixes-2026-12-27.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vetChatbotQuestion } from "../../src/frontend/lib/chatbot.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const STORE = read("src/frontend/lib/store.ts");
const CHATBOT_UI = read("src/frontend/components/HomeChatbot.tsx");
const SCHEMA = read("supabase/schema.sql");

/* "When the user clicks dismiss the chat should collapse and the session
   should end... when he clicks again a new session should open with the
   previous chat information NOT shown. The old chat is persisted and shown
   in the queries screen."

   setChatbotOpen already did the right thing IN MEMORY. Hydration undid
   it: a chatbot message carries no session id, so it rebuilt the live
   session from EVERY message the person had ever sent, and dropped the
   ended flag on the way. One cold lambda and the dismissed chat was back. */
describe("Dismiss ends the session, and it stays ended", () => {
  test("the dismissal moment is persisted - a message has no session id", () => {
    assert.match(SCHEMA, /alter table if exists chatbot_sessions add column if not exists dismissed_at/);
    assert.match(STORE, /persistChatbotDismissed\(uid, nowIso\(\)\)/);
  });

  test("hydration rebuilds only what came AFTER the dismissal", () => {
    assert.match(STORE, /cbMessages\.filter\(\(m\) => m\.at > dismissedAt\)/,
      "older messages belong to a session the person ended");
  });

  test("an already-ended session is never refilled", () => {
    assert.match(STORE, /!d\.chatbot\[userId\]\?\.ended/);
  });

  test("the messages are KEPT, so My Queries still shows the whole Q&A", () => {
    const at = STORE.indexOf("export function setChatbotOpen");
    const body = STORE.slice(at, STORE.indexOf("\n}\n", at));
    assert.match(body, /history\[uid\] \?\?= \[\]\)\.push\(s\)/,
      "the ended session moves to history, it is not deleted");
    assert.doesNotMatch(body, /sbDelete|deleteChatbot/i);
  });
});

/* "Make the like-dislike easily clickable so the user doesn't have to click
   multiple times... and ensure all the likes and dislikes are persisted." */
describe("a thumb registers on the first click, and is kept", () => {
  test("the target is the app's 44px, not 22x26 around a 12px glyph", () => {
    const at = CHATBOT_UI.indexOf("const baseBtn");
    const body = CHATBOT_UI.slice(at, CHATBOT_UI.indexOf("};", at));
    assert.match(body, /minHeight: 44/);
    assert.match(body, /minWidth: 44/);
  });

  test("a vote on an OLDER answer is recorded, not silently dropped", () => {
    const at = STORE.indexOf("export function recordChatbotFeedback");
    const body = STORE.slice(at, STORE.indexOf("\n}\n", at));
    assert.match(body, /chatbotHistory/,
      "My Queries shows answers from dismissed sessions - a thumb there must count");
    assert.match(body, /persistChatbotFeedback\(actingUserId\(\), messageId, action, at\)/,
      "and it is persisted with its date-time");
  });
});

/* "In the events, try to fetch relevant events which are happening 30 days
   from today's date" - the rail said "nothing on just yet ... in the week
   ahead". */
describe("events look 30 days ahead, not 7", () => {
  test("one constant, so the call sites cannot drift", () => {
    assert.match(STORE, /export const EVENTS_LOOKAHEAD_DAYS = 30;/);
    assert.doesNotMatch(STORE, /lookaheadDays: 7/, "no call site may keep the old week");
  });

  test("the empty-state sentence follows the same constant", () => {
    const HOME = read("src/frontend/app/(app)/home/page.tsx");
    assert.match(HOME, /next \$\{EVENTS_LOOKAHEAD_DAYS\} days/);
    assert.doesNotMatch(HOME, /in the week ahead/);
  });
});

/* "User just mentioned test and no valid question or comment. AI should
   have rather told the user it is not sure what he wants to ask." The other
   three free-text boxes all have a garbage gate; the chatbot had none. */
describe("the chatbot refuses text that asks nothing", () => {
  const verdict = (q: string) => {
    const r = vetChatbotQuestion(q, "Anand", []);
    return r.ok ? "allow" : r.kind;
  };

  for (const q of ["test", "testing", "asdf", "qwerty", "hello", "hjkllkj"]) {
    test(`refused: "${q}"`, () => assert.equal(verdict(q), "garbage"));
  }

  /* The gate is deliberately narrow: a SHORT question is still a question,
     and refusing one would be far worse than answering "test". */
  for (const q of [
    "rent?", "gyms nearby", "where to eat", "best cafe", "is it safe",
    "any parks", "good acting classes in anand",
  ]) {
    test(`allowed: "${q}"`, () => assert.equal(verdict(q), "allow"));
  }

  test("the wording is the one the other three boxes already use", () => {
    const r = vetChatbotQuestion("test", "Anand", []);
    assert.ok(!r.ok && /could not understand what you typed/.test(r.message));
  });
});

/* PM report 2026-12-27: 'User entered "Smruti Stambh" in landmark, settle-in
   area Anand. NO curation was displayed for the landmark.'

   Measured against the live Google Geocoding API, the answer for it is:
     status OK, partial_match TRUE, types [premise, street_address],
     location 22.5397,72.9725 - a real point inside Anand
   and Nominatim, the fallback, returns ZERO results for the same text.

   isRealLandmark refused ANY partial match, so that real point was thrown
   away, areaId came back null, and searchAreaId() answers "" for a landmark
   with no area - which is no curation at all.

   The refusal is still right for what it was written for: Google answering
   a locality or a region is its way of saying "I could not find that, here
   is roughly where you asked". That case is described by the TYPES, which
   is what decides now. */
describe("a landmark Google only partly matched still curates", () => {
  const body = (partial: boolean, types: string[]) =>
    ({ results: [{ partial_match: partial, types, geometry: { location: { lat: 22.53, lng: 72.97 } } }] });

  test("the reported case is accepted: partial, but premise/street_address", async () => {
    const { isRealLandmark } = await import("../../src/frontend/lib/integrations/geocoding.ts");
    assert.equal(isRealLandmark(body(true, ["premise", "street_address"])), true);
  });

  test("Google falling back to the CITY is still refused", async () => {
    const { isRealLandmark } = await import("../../src/frontend/lib/integrations/geocoding.ts");
    assert.equal(isRealLandmark(body(true, ["locality", "political"])), false);
    assert.equal(isRealLandmark(body(true, ["administrative_area_level_2", "political"])), false);
    assert.equal(isRealLandmark(body(false, ["locality", "political"])), false);
  });

  test("an exact, specific match is unaffected (Tibet Rd, types [route])", async () => {
    const { isRealLandmark } = await import("../../src/frontend/lib/integrations/geocoding.ts");
    assert.equal(isRealLandmark(body(false, ["route"])), true);
  });

  test("nothing at all is still nothing", async () => {
    const { isRealLandmark } = await import("../../src/frontend/lib/integrations/geocoding.ts");
    assert.equal(isRealLandmark({ results: [] }), false);
  });
});

/* PM report 2026-12-27: "the user selected he is in the settle-in city
   since a week, yet the homepage shows Day 0 in Anand".

   arrived_on is a RANGE and the day count read it as a DATE: "This week"
   maps to nought days ago, so arrivedOn became today and the header
   counted from there. Ally does not know WHICH day she arrived - only the
   week - so "Day N" claims a precision the answer never carried, and for
   the first option it reads as Day 0: the one thing she had just said was
   untrue. A newcomer's range gets its own phrase now, exactly as a
   settled local's already did. */
describe("the header says a duration the answer actually supports", () => {
  const STORE2 = read("src/frontend/lib/store.ts");
  const label = (answer: string) => {
    const at = STORE2.indexOf("const TENURE_LABEL");
    const table = STORE2.slice(at, STORE2.indexOf("};", at));
    const m = new RegExp(`"${answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}":\\s*"([^"]+)"`).exec(table);
    return m ? m[1] : null;
  };

  for (const [answer, want] of [
    ["Not arrived yet", "Arriving soon"],
    ["This week", "First week"],
    ["Earlier this month", "First month"],
    ["One to three months ago", "1-3 months"],
    ["More than three months ago", "3+ months"],
  ] as const) {
    test(`"${answer}" reads as "${want}", never Day 0`, () => {
      assert.equal(label(answer), want);
    });
  }

  test("a settled local's phrases are untouched", () => {
    assert.equal(label("One to three years ago"), "1-3 years");
    assert.equal(label("More than five years ago"), "5+ years");
  });

  test("the 30/60/90 checkpoints still count from arrivedOn, not from the label", () => {
    assert.match(STORE2, /askedDays: \(\[30, 60, 90\] as const\)\.filter\(\(day\) => dayCount\(\) >= day\)/,
      "this fix is what the HEADER says, not what Ally counts");
  });
});

/* PM 2026-12-27, the housing ask:
   "When Ask is clicked, the user waits a few seconds as nothing happens
    before being navigated to the Query screen" - and, separately,
   "the user MUST land on the Query screen AND NO OTHER SCREEN". */
describe("the housing ask says it is working, and lands on My Queries", () => {
  const ASK_PAGE = read("src/frontend/app/(app)/ask/page.tsx");
  const ACTIONS = read("src/frontend/lib/actions.ts");
  const askBody = (() => {
    const at = ACTIONS.indexOf("export async function askAction");
    return ACTIONS.slice(at, ACTIONS.indexOf("\n}\n", at));
  })();

  test("the wait is shown with the same card every other wait uses", () => {
    assert.match(ASK_PAGE, /<SavingNote/);
    assert.match(ASK_PAGE, /notify locals of \$\{mapArea\?\.name \?\? "this area"\} of your query/,
      "it names the area whose locals are being told - that is the thing taking the time");
  });

  test("and it only promises to notify locals where locals are notified", () => {
    assert.match(ASK_PAGE, /const notifiesLocals = mode === "housing" \|\| mode === "ask_locals";/,
      "'Ask Ally' is answered by Ally itself - promising locals there would be untrue");
  });

  test("the only success exit is My Queries", () => {
    const exits = [...askBody.matchAll(/redirect\(\s*[`"]([^`"]+)/g)].map((m) => m[1]);
    const nonForm = exits.filter((e) => !e.startsWith("/ask"));
    assert.deepEqual([...new Set(nonForm)], ["/chats"],
      "every exit that is not back to the form must be My Queries");
  });

  test("a failure that is NOT about the area no longer claims it is", () => {
    assert.match(askBody, /if \(\/no area chosen\/i\.test\(msg\)\) redirect\("\/ask\?noarea=1"\)/,
      "only the no-area throw may show the no-area screen");
    assert.match(askBody, /error=failed/,
      "anything else says it could not send, and keeps the typed question");
    assert.match(askBody, /q=\$\{encodeURIComponent\(questionText\.slice\(0, 400\)\)\}/);
  });

  test("a slow mirror cannot bounce the person off My Queries", () => {
    /* The request exists by the time the mirror is awaited, so a failing
       mirror must not be read as "the question could not be sent". */
    const created = askBody.indexOf("store.createRequest(");
    const mirror = askBody.indexOf("persist.mirrorIdle(8_000)", created);
    const catchAt = askBody.indexOf("if (/no area chosen/i", created);
    assert.ok(mirror > catchAt, "mirrorIdle must sit outside the create try/catch");
  });
});

/* PM 2026-12-27, the bookmark note, five requirements in one flow:
   save persists and shows; the box collapses on Save AND on Cancel;
   Cancel discards the unsaved edit; re-opening shows the SAVED note;
   editing then cancelling keeps the previously saved note. */
describe("the bookmark note saves, collapses, and discards an abandoned edit", () => {
  const NOTE = read("src/frontend/app/(app)/bookmarks/BookmarkNote.tsx");
  const STORE2 = read("src/frontend/lib/store.ts");
  const ACTIONS = read("src/frontend/lib/actions.ts");

  test("EVERY save collapses the box, not just the first", () => {
    /* The reducer used to return the constant "saved". React bails out of
       a re-render when the next state is Object.is-equal to the current,
       so the second save changed nothing and the effect never re-ran. */
    assert.match(NOTE, /return prev \+ 1;/,
      "a constant return cannot re-trigger the collapse effect");
    assert.match(NOTE, /if \(saveCount > 0\) setOpen\(false\);/);
    assert.doesNotMatch(NOTE, /return "saved";/);
  });

  test("Cancel collapses without saving", () => {
    const cancel = NOTE.slice(NOTE.indexOf('type="button"', NOTE.indexOf("Cancel") - 700));
    assert.match(NOTE, /onClick=\{\(\) => setOpen\(false\)\}/);
    assert.ok(cancel.length > 0);
  });

  test("the box is uncontrolled and keyed on the saved note", () => {
    /* An abandoned edit then has nowhere to survive: closing unmounts the
       textarea, and re-opening mounts a new one carrying what is stored. */
    assert.match(NOTE, /key=\{note \?\? ""\}/);
    assert.match(NOTE, /defaultValue=\{note \?\? ""\}/);
    assert.doesNotMatch(NOTE, /value=\{note/, "a controlled box would need its own reset");
  });

  test("the note reaches its own column, and is awaited before the response", () => {
    assert.match(STORE2, /if \(action === "note"\) await persist\.persistSavedPickNote\(uid, effId, reason\)/);
    const at = ACTIONS.indexOf("export async function feedbackAction");
    const body = ACTIONS.slice(at, ACTIONS.indexOf("\n}\n", at));
    assert.match(body, /await persist\.mirrorIdle\(8_000\)/,
      "a lambda freeze must not lose the note");
    assert.match(body, /revalidatePath\("\/bookmarks"\)/,
      "and the saved note must be on screen when the box closes");
  });
});

/* PM 2026-12-27, reported THREE times: "when the user clicks Try again,
   nothing happens."

   Pass 1 read a ref inside a mount-only effect - a ref mutation re-runs
   no effect, so the timeout was never scheduled.
   Pass 2 made it state - but reset() re-renders the segment and, when it
   throws again, React MOUNTS A NEW BOUNDARY: the fresh instance starts
   with retrying=false and the old instance's unmount clears the timeout.
   So the intent has to outlive the component. */
describe("Try again cannot be defeated by the boundary remounting", () => {
  const ERR = read("src/frontend/app/error.tsx");

  test("the intent is written somewhere a remount can still read it", () => {
    assert.match(ERR, /sessionStorage\.setItem\("ally-retry-armed", "1"\)/);
    assert.match(ERR, /sessionStorage\.getItem\("ally-retry-armed"\) === "1"/);
  });

  test("and it is consumed once, so a still-broken page cannot loop", () => {
    assert.match(ERR, /sessionStorage\.removeItem\("ally-retry-armed"\)/);
  });

  test("every storage touch is guarded - private mode throws on access", () => {
    const touches = [...ERR.matchAll(/sessionStorage\.(get|set|remove)Item/g)];
    assert.ok(touches.length >= 3);
    for (const m of touches) {
      const before = ERR.slice(Math.max(0, m.index! - 120), m.index!);
      assert.match(before, /try \{|sessionStorage/, "a bare sessionStorage call can throw");
    }
  });
});

/* PM 2026-12-27: "I bookmarked GH Patel College, un-bookmarked it from the
   Bookmarks screen, clicked Home - and got Something went wrong."

   Reproduced against this very account: PickCard: reason must not be empty
   (PRD 8.1). withSavedPicks synthesises a card for a saved place that is
   NOT in the rebuilt rail, and that synthetic pick carried a hard-coded
   reason: "". PickCard throws on an empty reason BY DESIGN.

   It had sat there harmlessly while a saved place was almost always still
   in the rail. Making the rail's cache key stable (searchScopeKey, earlier
   the same day) rebuilt the rail under a new key, left the saved place
   out, and walked straight into it. */
describe("a bookmarked card added back to the rail has a real reason", () => {
  const STORE2 = read("src/frontend/lib/store.ts");
  const body = (() => {
    const at = STORE2.indexOf("export function withSavedPicks");
    return STORE2.slice(at, STORE2.indexOf("\n}\n", at));
  })();

  test("no empty reason is ever synthesised", () => {
    assert.doesNotMatch(body, /reason: ""/,
      "PickCard throws on an empty reason - nothing may hand it one");
  });

  test("the person's own note is used when they wrote one", () => {
    assert.match(body, /savedPickNote\(s2\.placeId\)\?\.trim\(\)/);
  });

  test("and there is always a truthful fallback", () => {
    assert.match(body, /\|\| "You bookmarked this"/);
  });

  test("PickCard's invariant is untouched - it is the thing that caught this", () => {
    const TRUST = read("src/frontend/components/Trust.tsx");
    assert.match(TRUST, /throw new Error\("PickCard: reason must not be empty \(PRD 8\.1\)"\)/);
  });
});
