/* PM report 2026-12-10: the Welcome back screen, "Those details don't
   match" on credentials the person believed were right, a bare
   "[object Event]" in the console, and a completely unstyled page.

   WHAT WAS AND WAS NOT A DEFECT, checked rather than assumed. The auth
   path is sound: email is normalised on both sides (signing up as
   "Test123@Test.com" and logging in as "test123@test.com" works), the
   scrypt verify is sound, and an account created in one process logs in
   from the next, so a dev-server restart does not lose it. The unstyled
   page and the console Event are one thing, not two: /login serves a
   stylesheet link and its card markup at head, so that screenshot is an
   asset that failed to load in the browser, not a layout to redesign.

   The one real dead end: an account created through Google has NO
   password by design, so every password attempt on it returns "mismatch"
   with nothing to try next. The message now names the way out. */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAccount, confirmAccount, authenticate, authenticateGoogle, accountCount } from "../../src/frontend/lib/auth.ts";
import { db, resetStore } from "../../src/frontend/lib/store.ts";

const LOGIN = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "app", "login", "page.tsx"), "utf8");

const signUp = (email: string, password: string) => {
  const made = createAccount({ email, password, via: "email" });
  if ("error" in made) throw new Error(made.error);
  const token = db().confirmTokens.at(-1)!.token;
  const ok = confirmAccount(token);
  if ("error" in ok) throw new Error(ok.error);
  return ok.account;
};

describe("logging back in with the address and password you signed up with", () => {
  test("the password you signed up with is accepted", () => {
    resetStore();
    signUp("tanu@example.in", "Correct-Horse-9");
    const r = authenticate("tanu@example.in", "Correct-Horse-9");
    assert.ok(!("error" in r), "a correct password must not be refused");
  });

  test("the address is not case sensitive, either way round", () => {
    resetStore();
    signUp("Tanu.M@Example.in", "Correct-Horse-9");
    assert.ok(!("error" in authenticate("tanu.m@example.in", "Correct-Horse-9")));
    assert.ok(!("error" in authenticate("  TANU.M@EXAMPLE.IN  ", "Correct-Horse-9")));
  });

  test("a wrong password and an unknown address answer the SAME way", () => {
    resetStore();
    signUp("tanu@example.in", "Correct-Horse-9");
    const wrong = authenticate("tanu@example.in", "not-the-password");
    const unknown = authenticate("nobody@example.in", "not-the-password");
    assert.deepEqual(wrong, unknown,
      "one answer for both, or this screen enumerates who is on Ally");
  });

  test("an unconfirmed account says so, and is NOT the mismatch message", () => {
    resetStore();
    const made = createAccount({ email: "new@example.in", password: "Correct-Horse-9", via: "email" });
    if ("error" in made) throw new Error(made.error);
    const r = authenticate("new@example.in", "Correct-Horse-9");
    assert.deepEqual(r, { error: "unconfirmed" },
      "a person who never clicked the link must not be told their details are wrong");
  });
});

describe("the Google dead end the report landed in", () => {
  test("a Google account has no password, so a password can never work", () => {
    resetStore();
    const made = createAccount({ email: "g@example.in", via: "google" });
    if ("error" in made) throw new Error(made.error);
    confirmAccount(db().confirmTokens.at(-1)!.token);
    assert.deepEqual(authenticate("g@example.in", "anything-at-all"), { error: "mismatch" });
    assert.ok(!("error" in authenticateGoogle("g@example.in")), "Google is the way in");
  });

  test("the mismatch message names that way out", () => {
    assert.ok(/If you signed up with Google/.test(LOGIN),
      "a person stuck on a Google account needs somewhere to go");
    assert.ok(/that account has no password/.test(LOGIN));
  });

  test("it is said for EVERY mismatch, never only for a Google address", () => {
    /* Saying it only when the address is a Google one would reveal that the
       address exists - the enumeration auth.authenticate returns one answer
       to prevent. The hint lives inside the single mismatch branch. */
    const branch = LOGIN.slice(LOGIN.indexOf('error === "mismatch"'),
                               LOGIN.indexOf('error === "unconfirmed"'));
    assert.ok(branch.includes("If you signed up with Google"),
      "the hint must sit in the one generic mismatch branch");
    assert.ok(!/error === "use_google"|isGoogleAccount|via === "google"/.test(LOGIN),
      "the screen must never branch on whether the address is a Google one");
  });
});

/* PM 2026-12-13, on how the failing account was made: "create account using
   test email" - so email and password, not Google. The whole sequence was
   then reproduced end to end (sign up, confirm, onboarding, SAVE the
   profile, log back in) and it passes, which means the account was simply
   not in the process being logged in to.

   That has one common cause in development, and it is invisible from the
   outside: the dev snapshot is written to process.cwd(), so a sign-up made
   under one checkout does not exist under another, and the screen says
   exactly what it says for a wrong password. The SCREEN must keep saying
   one thing - anything else enumerates who is on Ally - so the server log
   is where the difference is told. */
describe("the whole sequence the PM described, end to end", () => {
  test("sign up, confirm, save the profile, log back in", async () => {
    const { db, applyOnboardingAnswers, setActingUser, resetStore } =
      await import("../../src/frontend/lib/store.ts");
    resetStore();
    const made = createAccount({ email: "test123@test.com", password: "Test-1234-abcd", via: "email" });
    if ("error" in made) throw new Error(made.error);
    const ok = confirmAccount(db().confirmTokens.at(-1)!.token);
    if ("error" in ok) throw new Error(ok.error);
    setActingUser(ok.account.userId);
    applyOnboardingAnswers({ name: "Tanu", city: "Kohima" }, "A summary.", "Public.");
    assert.ok(!("error" in authenticate("test123@test.com", "Test-1234-abcd")),
      "saving the profile must not cost the person their account");
  });

  test("a sign-up shorter than the minimum never becomes an account", () => {
    const short = createAccount({ email: "short@test.com", password: "Test-1234", via: "email" });
    assert.deepEqual(short, { error: "weak_password" },
      "and the screen says 'Use at least 12 characters', so this is never silent");
  });

  test("the process can say how many accounts it holds, for the dev log only", () => {
    assert.equal(typeof accountCount(), "number");
    const actions = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend",
      "lib", "actions.ts"), "utf8");
    assert.ok(actions.includes('process.env.NODE_ENV !== "production"'),
      "the diagnostic never runs in production");
    assert.ok(actions.includes("NO ACCOUNT for") && actions.includes("WRONG PASSWORD for"),
      "the log distinguishes the two causes the screen deliberately cannot");
    assert.ok(!LOGIN.includes("NO ACCOUNT for"),
      "and none of it reaches the screen, which would enumerate who is on Ally");
  });
});

const F = (...parts: string[]) => readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...parts), "utf8");

describe("PM 2026-12-24 URGENT: a transient marker-read failure must not bounce a signed-in user to /onboarding", () => {
  const SESSION = F("lib", "session.ts");
  const SUPABASE = F("lib", "supabase.ts");

  test("requireUser reads the completion marker with a STRICT read and retries 4x", () => {
    const req = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.match(req, /fetchProfileConfirmedAtStrict\(account\.userId\)/);
    assert.match(req, /for \(let attempt = 0; attempt < 4; attempt\+\+\)/);
    assert.match(req, /setTimeout\(r, 400\)/);
  });

  test("only a definitive empty answer means 'not done'; persistent DB failure passes the gate (logged)", () => {
    const req = SESSION.slice(SESSION.indexOf("export async function requireUser"));
    assert.match(req, /if \(confirmedAt\) \{\s*\n\s*store\.markOnboardingCompleted\(confirmedAt\);\s*\n\s*\} else if \(lastError\) \{/);
    assert.match(req, /passing the gate/);
  });

  test("sbSelect still answers [] on failure (reads never break a page); sbSelectStrict throws", () => {
    assert.match(SUPABASE, /export async function sbSelect\([\s\S]*?sbSelectStrict\(table, query\)\.catch/);
    const strict = SUPABASE.slice(SUPABASE.indexOf("export async function sbSelectStrict"));
    assert.match(strict, /if \(!res\.ok\) \{\s*\n[\s\S]*?throw new Error\(`supabase \$\{table\} GET/);
  });

  test("persist exposes the strict marker read alongside the tolerant one", () => {
    const P = F("lib", "persist.ts");
    assert.match(P, /export async function fetchProfileConfirmedAtStrict\(userId: string\)/);
    assert.match(P, /sbSelectStrict\(\s*\n?\s*"profiles"/);
  });
});

describe("PM 2026-12-24: a gibberish landmark never produces an error screen", () => {
  test("setSearchLandmarkAction catches a failed resolve - 'abx' just means not placed", () => {
    const A = F("lib", "actions.ts");
    const fn = A.slice(A.indexOf("export async function setSearchLandmarkAction"), A.indexOf("/* -------------------------------------------------------------- feedback"));
    assert.match(fn, /try \{\s*\n\s*\(\{ areaId \} = await store\.resolveLandmark\(text\)\);\s*\n\s*\} catch/);
    assert.match(fn, /store\.setSearchFromLandmark\(text, areaId, seq\)/, "still stores the text with areaId null");
  });

  test("the error boundary reloads once on a stale Server Action id (deploy skew), resets otherwise", () => {
    const E = F("app", "error.tsx");
    assert.match(E, /was not found on the server\|Failed to find Server Action/i);
    assert.match(E, /window\.location\.reload\(\)/);
    assert.match(E, /sessionStorage\.getItem\("ally-reloaded-for-action"\)/, "reloads at most once");
  });
});

describe("PM 2026-12-24 URGENT: Home must not render empty on a cold lambda", () => {
  test("the home page bounds the areas fetch at 5s instead of awaiting the whole live chain", () => {
    const H = F("app", "(app)", "home", "page.tsx");
    assert.match(H, /await Promise\.race\(\[\s*\n\s*areas\.getAreas\(\)\.catch\(\(\) => \[\]\),\s*\n\s*new Promise\(\(r\) => setTimeout\(r, 5_000\)\),\s*\n\s*\]\);/,
      "a slow/failed cold-lambda fetch loses the race; rails read the snapshot");
    assert.ok(!/await areas\.getAreas\(\);/.test(H), "the unbounded await is gone");
  });

  test("the chat bubble trims trailing newlines and the thumbs row sits tight (no line gap)", () => {
    const C = F("components", "HomeChatbot.tsx");
    /* PM 2026-12-27: trailing whitespace still trimmed (\s+$ covers a
       trailing space too), and runs of newlines INSIDE the answer now
       collapse - a blank line under pre-wrap was far taller than a
       soft-wrapped line's leading, which is the inconsistent gap. */
    assert.match(C, /\.replace\(\/\\s\+\$\/, ""\)/);
    assert.match(C, /m\.text\.replace\(\/\\n\{2,\}\/g, "\\n"\)/);
    /* PM 2026-12-27: 44x44 thumb target; the padding carries the gap. */
    assert.match(C, /gap: 2, marginTop: 0 \}\}/);
    assert.match(C, /is-answered" style=\{\{ display: "inline-flex", marginTop: 2 \}\}/);
  });
});

describe("PM 2026-12-24: plan ADD / delete / done taps are instant (optimistic)", () => {
  test("the plan row applies done and delete optimistically in a transition", () => {
    const R = F("app", "(app)", "plan", "PlanStepRow.tsx");
    assert.match(R, /useOptimistic\(false, \(_s, _v: true\) => true\)/, "delete: row removed optimistically");
    assert.match(R, /if \(removed\) return null;/);
    /* 2026-12-27: between the optimistic apply and the transition the row
       now signals the milestone bar what it just did, so the bar moves on
       the tap too (it was a plain function of the server's counts and sat
       lit until the round trip). The apply still comes FIRST and the post
       still happens inside the transition - which is what this test is
       about - so that order is what is asserted, not the old spelling. */
    assert.match(R, /applyDone\(!isDone\);[\s\S]{0,250}?startTransition\(async \(\) => \{[\s\S]{0,80}?planStepAction\(fd\)/);
    assert.match(R, /applyRemoved\(true\);[\s\S]{0,250}?startTransition\(async \(\) => \{[\s\S]{0,80}?planDeleteStepAction\(fd\)/);
  });

  test("the section ADD appends the new row optimistically while the action runs", () => {
    const S = F("app", "(app)", "plan", "PlanSection.tsx");
    assert.match(S, /useOptimistic<Step\[\], Step>\(\[\], \(cur, s\) => \[...cur, s\]\)/);
    assert.match(S, /applyAdded\(\{[\s\S]*?id: `tmp-\$\{Date\.now\(\)\}`/);
    assert.match(S, /startTransition\(\(\) => planAddCustomAction\(fd\)\)/);
  });

  test("plan server actions flush the mirror with a 1.5s bound, not the 6s default", () => {
    const A = F("lib", "actions.ts");
    const step = A.slice(A.indexOf("export async function planStepAction"), A.indexOf("export async function planDeleteStepAction"));
    assert.match(step, /await persist\.mirrorIdle\(1500\);/);
    const del = A.slice(A.indexOf("export async function planDeleteStepAction"), A.indexOf("export async function planTargetDateAction"));
    assert.match(del, /await persist\.mirrorIdle\(1500\);/);
  });
});

describe("PM 2026-12-24: lanterns are earned, never seeded; reports shows the acting user; rhythm arrows swap only the card", () => {
  test("lanternsOf has no seed base - only lantern events count, 0 shows 0", () => {
    const S = F("lib", "store.ts");
    const fn = S.slice(S.indexOf("export function lanternsOf"), S.indexOf("/**", S.indexOf("export function lanternsOf")));
    assert.ok(!/seed\.users/.test(fn), "no seed base in the lantern calculation");
    assert.match(fn, /Math\.max\(0, delta\)/);
  });

  test("impactView defaults to the acting user, not a seeded demo account", () => {
    const S = F("lib", "store.ts");
    assert.match(S, /export function impactView\(helperId = actingUserId\(\)\)/);
  });

  test("the rhythm week arrows are buttons that fetch /api/rhythm/week - no Link, no page reload", () => {
    const R = F("components", "RhythmProgress.tsx");
    assert.ok(!/<Link/.test(R), "no navigation links remain in the chart");
    assert.match(R, /fetch\(`\/api\/rhythm\/week\?weeksBack=\$\{next\}`\)/);
    assert.match(R, /onClick=\{\(\) => showWeek\(weeksBack \+ 1\)\}/);
    const ROUTE = F("app", "api", "rhythm", "week", "route.ts");
    assert.match(ROUTE, /await requireUser\(\);/);
    assert.match(ROUTE, /rhythmDays\(weeksBack\)/, "the week is computed from the DB-hydrated rhythm slots");
  });

  test("the weekly rhythm GRAPH stays in Reports; the week-strip card is removed (PM 2026-12-24)", () => {
    const REP = F("app", "(app)", "reports", "page.tsx");
    assert.match(REP, /<RhythmCharts \{\.\.\.rhythmProgress\(\)\} \/>/, "the graph card renders");
    assert.ok(!/<RhythmProgress/.test(REP.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")), "the strip card is gone");
  });

  test("the add button reads 'Add' - no 'Rythm' label is user-facing", () => {
    const A = F("app", "(app)", "rhythm", "AddAnything.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(A, /existing\.length === 0 \? "Add" : "Add more"/);
    assert.ok(!/"Add to Rythm"/.test(A), "no misspelled label in code (comments excepted)");
  });
});

describe("PM 2026-12-24: the Done filter view shows only done tasks, and a friendly empty state", () => {
  test("CSS: in the Done view, categories with no done task are hidden entirely, except Getting around; ADD never shows", () => {
    const CSS = F("app", "globals.css");
    assert.match(CSS, /\.pl\[data-filter="done"\] \.section:not\(#pl-sec-transport\):not\(:has\(\.pl-item\[data-done="true"\]\)\) \{ display: none; \}/,
      "a category with zero done tasks disappears (header, empty text and ADD) in the Done view");
    assert.match(CSS, /\.pl\[data-filter="done"\] \.pl-add \{ display: none; \}/, "no ADD button in the Done view");
    assert.match(CSS, /\.pl\[data-filter="done"\]:not\(:has\(\.pl-item\[data-done="true"\]\)\) \.pl-done-empty \{ display: block; \}/,
      "when nothing is done anywhere, the friendly message shows");
  });

  test("the plan page renders the empty-done message inside the sections list", () => {
    const P = F("app", "(app)", "plan", "page.tsx");
    assert.match(P, /<p className="pl-done-empty muted"[^>]*>\s*\n?\s*No planned task is done yet\./);
  });
});

describe("PM 2026-12-24: the done-slider is one tap, and hover says done is final", () => {
  test("the toggle and delete forms stopPropagation - a slider tap never expands the row", () => {
    const R = F("app", "(app)", "plan", "PlanStepRow.tsx");
    /* +600: the handler grew a progress signal and a finally. */
    const toggle = R.slice(R.indexOf("applyDone(!isDone)"), R.indexOf("planStepAction(fd)") + 600);
    const del = R.slice(R.indexOf("applyRemoved(true)"), R.indexOf("planDeleteStepAction(fd)") + 600);
    assert.match(toggle, /onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
    assert.match(del, /onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
  });

  test("hovering a not-done task says once done it can't be undone; the switch is a bigger tap target", () => {
    const R = F("app", "(app)", "plan", "PlanStepRow.tsx");
    assert.match(R, /title=\{isDone \? undefined : "Slide the switch right to mark this done - once done, it can't be undone"\}/);
    assert.match(R, /width: 52, height: 28/);
  });
});

describe("PM 2026-12-24: the My Queries header says locals AND Ally conversations are shown", () => {
  test("subtitle and empty state both name locals' replies and the Ally chat", () => {
    const P = F("app", "(app)", "chats", "page.tsx");
    assert.match(P, /Ask your questions to locals here - their replies appear with them\. Your chat\s*\n?\s*conversation with Ally is shown here too\./);
    assert.match(P, /Ask locals a question, or chat with Ally from Home - the question and every reply, from locals or from Ally, live here\./);
  });
});

describe("PM 2026-12-24: supporting text is justified to the container width", () => {
  test(".fc-lead has no max-width cap and is justified", () => {
    const CSS = F("app", "globals.css");
    const lead = CSS.slice(CSS.indexOf(".fc-lead {"), CSS.indexOf(".fc-lead {") + 600);
    assert.match(lead, /width:\s*100%;\s*max-width:\s*none;\s*text-align:\s*justify;/);
    assert.ok(!/max-width: 620px/.test(lead), "the 620px cap that made the subtext narrower than the card below is gone");
  });
});

describe("PM 2026-12-24: interest label, 'others' pin, and area placeholder", () => {
  test("the interest label is just 'Interests' - no '(hashtags)' bracket; pins stay", () => {
    const C = F("app", "(app)", "chats", "new", "CreateChatForm.tsx");
    assert.ok(!/\(hashtags\)/.test(C.replace(/\/\*[\s\S]*?\*\//g, "")), "no bracketed 'hashtags' label");
    const bareC = C.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bareC, /^\s*Interests\s*<\/span>/m, "the label is 'Interests' alone");
    assert.match(C, /#\{t\}/, "the # pins render unchanged");
  });

  test("an 'others' pin is always offered, last", () => {
    const C = F("app", "(app)", "chats", "new", "CreateChatForm.tsx");
    assert.match(C, /\.\.\.new Set\(\[\.\.\.ownInterests, \.\.\.SUGGESTED_TAGS\]\), "others"\]/);
  });

  test("with no current area the dropdown says 'Choose an area', never a dash", () => {
    const C = F("app", "(app)", "chats", "new", "CreateChatForm.tsx");
    assert.match(C, /defaultAreaName === "-"\s*\n?\s*\? <option value="">Choose an area<\/option>/);
    assert.match(C, /defaultAreaName === "-"[\s\S]*?Choose an area[\s\S]*?My current area \(\{defaultAreaName\}\)/,
      "dash placeholder only in the has-area branch; 'Choose an area' when none");
  });
});

describe("PM 2026-12-24: 'Where? (optional)' sits nearer the dropdown than the pins", () => {
  test("the Where? group carries extra top margin, separating it from the interest pins", () => {
    const C = F("app", "(app)", "chats", "new", "CreateChatForm.tsx");
    assert.match(C, /<label className="fc-group" style=\{\{ marginTop: 12 \}\}>/);
  });
});

describe("PM 2026-12-24: Ask button spacing and gating", () => {
  test("the Ask button has top margin - it no longer touches the area dropdown", () => {
    const CSS = F("app", "globals.css");
    const ask = CSS.slice(CSS.indexOf(".fc-ask {"), CSS.indexOf(".fc-ask {") + 300);
    assert.match(ask, /margin-top: 20px;/);
  });

  test("Ask enables on a typed question alone - preferences are optional and never gate it", () => {
    const C = F("app", "(app)", "chats", "new", "CreateChatForm.tsx");
    assert.match(C, /const canAsk = question\.trim\(\)\.length > 0;/);
    assert.match(C, /disabled=\{!canAsk\}/);
    assert.ok(!/canAsk.*prefCount|prefCount.*canAsk/.test(C), "prefCount never enters the canAsk gate");
  });
});

describe("PM 2026-12-24: the generated profile/summary persists even if never approved", () => {
  test("persist carries persistProfileDraft + fetchLatestProfileDraft (ai_draft rows only, profiles stays unconfirmed)", () => {
    const P = F("lib", "persist.ts");
    assert.match(P, /export async function persistProfileDraft\(/);
    assert.match(P, /source: "ai_draft"/);
    assert.match(P, /export async function fetchLatestProfileDraft\(/);
    assert.ok(!/persistProfile\(/.test(P.slice(P.indexOf("export async function persistProfileDraft"), P.indexOf("export async function fetchLatestProfileDraft"))), "the draft write never touches the profiles row / confirmed_at");
  });

  test("the summarize route persists the draft on every answer path and flushes briefly; GET hydrates it", () => {
    const R = F("app", "api", "summarize", "route.ts");
    assert.match(R, /persist\.mirror\(\(\) => persist\.persistProfileDraft\(account\.userId/);
    assert.match(R, /await persist\.mirrorIdle\(1500\);/);
    assert.match(R, /export async function GET\(\)/);
    assert.match(R, /fetchLatestProfileDraft\(account\.userId\)/);
  });

  test("the review form hydrates from the persisted draft before the live writer", () => {
    const F2 = F("app", "onboarding", "review", "ReviewForm.tsx");
    assert.match(F2, /fetch\("\/api\/summarize"\)\s*\n\s*\.then[\s\S]*?d\.draft\.summaryPrivate/);
  });

  test("Settings 'How others see you' shows the summary regardless of visibility, and Save only when edited", () => {
    const C = F("app", "(app)", "me", "Controls.tsx");
    const comp = C.slice(C.indexOf("export function PublicSummaryToggle"), C.indexOf("export function", C.indexOf("export function PublicSummaryToggle") + 10));
    assert.match(comp, /value=\{text\}/, "the summary text is shown in Settings by default");
    assert.match(comp, /const dirty = text !== summary \|\| on !== visible;/);
    assert.match(comp, /\{dirty && <button type="submit" className="st-btn btn-slim-dark">Save<\/button>\}/, "Save appears only after an edit");
    assert.match(comp, /on \? "Shown" : "Hidden"/, "the pill states the visibility status");
  });

  test("PM 2026-12-27: the summary cap is 1000 (not 300), shown as a counter, and Save never truncates the displayed text", () => {
    const S = F("lib", "store.ts");
    const L = F("lib", "summaryLimits.ts");
    assert.match(L, /export const PUBLIC_SUMMARY_MAX = 1000;/);
    assert.match(L, /export const PRIVATE_SUMMARY_MAX = 4000;/);
    const Lcode = L.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/node:crypto|node:fs|node:path/.test(Lcode), "summaryLimits stays client-safe");
    assert.match(S, /export \{ PUBLIC_SUMMARY_MAX, PRIVATE_SUMMARY_MAX \} from "\.\/summaryLimits\.ts";/);
    /* the two client components must NOT import the store (webpack node: scheme error) */
    assert.ok(!/from "@\/lib\/store"/.test(F("app", "(app)", "me", "Controls.tsx")));
    assert.ok(!/from "@\/lib\/store"/.test(F("app", "(app)", "profile", "PrivateSummaryForm.tsx")));
    assert.ok(!/slice\(0, 300\)/.test(S), "no 300-char slice left on any summary write path");
    assert.equal(S.match(/slice\(0, PUBLIC_SUMMARY_MAX\)/g)?.length, 2, "both public-summary writes use the shared max");
    const C = F("app", "(app)", "me", "Controls.tsx");
    const comp = C.slice(C.indexOf("export function PublicSummaryToggle"), C.indexOf("export function", C.indexOf("export function PublicSummaryToggle") + 10));
    assert.match(comp, /maxLength=\{PUBLIC_SUMMARY_MAX\}/, "the Settings textarea allows the full summary");
    assert.match(comp, /\{text\.length\}\/\{PUBLIC_SUMMARY_MAX\}/, "the max is SHOWN as n/1000");
    const P = F("app", "(app)", "profile", "PrivateSummaryForm.tsx");
    assert.match(P, /maxLength=\{PRIVATE_SUMMARY_MAX\}/);
    assert.match(P, /\{len\}\/\{PRIVATE_SUMMARY_MAX\}/, "the Profile screen shows its own n/4000 counter");
  });
});

test("PM 2026-12-27: 'Updated: {date time}' pin sits LEFT of the Shown/Hidden pill, in the Connected green", () => {
  const C = F("app", "(app)", "me", "Controls.tsx");
  const head = C.slice(C.indexOf('className="st-head"'), C.indexOf("</span>", C.indexOf('on ? "Shown"')));
  assert.ok(head.indexOf("Updated: {stamp(savedAt)}") !== -1 && head.indexOf("Updated: {stamp(savedAt)}") < head.indexOf('on ? "Shown"'),
    "the Updated pin renders before (left of) the Shown/Hidden pill");
  assert.match(head, /st-pill st-pill-green">Updated: \{stamp\(savedAt\)\}<\/span>/, "same green class as the Connected pill");
  const P = F("app", "(app)", "profile", "PrivateSummaryForm.tsx");
  const phead = P.slice(P.indexOf('className="row"'), P.indexOf("Private to you"));
  assert.ok(phead.indexOf("Updated: {stamp(savedAt)}") !== -1, "Profile header carries the pin too");
});

/* PM 2026-12-27: "hovering Try again shows no hand icon and the button does
   not click."

   ROOT CAUSE: the error screen reuses .working-overlay, the LOADING veil,
   which carries `pointer-events: none` so the controls underneath a loader
   stay usable. On a loader that is right - it has no controls of its own.
   The error screen has a BUTTON, and pointer-events:none on the container
   disables everything inside it: no :hover, no cursor (.btn does declare
   cursor:pointer), no click. The press never reached the handler at all,
   which is the real reason "Try again" appeared to do nothing.

   The two genuine loaders (SavingNote, AreaSelect's FetchingNote) are
   role="status" and must KEEP pointer-events:none, so the opt-in is a
   modifier on the error screen rather than a change to the shared rule. */
test("PM 2026-12-27: Try again is actually clickable - the error overlay opts back into pointer events", () => {
  const E = F("app", "error.tsx");
  const CSS = F("app", "globals.css");
  assert.match(E, /className="working-overlay working-overlay-interactive"/,
    "the error overlay must opt back in; .working-overlay alone is pointer-events:none");
  assert.match(CSS, /\.working-overlay-interactive \{ pointer-events: auto; \}/,
    "and the modifier must exist in the stylesheet");
  /* The loaders must NOT gain pointer events - they veil a busy screen. */
  for (const f of [["components", "SavingNote.tsx"], ["components", "AreaSelect.tsx"]] as const) {
    assert.doesNotMatch(F(...f), /working-overlay-interactive/,
      `${f[1]} is a loader and must stay click-through`);
  }
});

test("PM 2026-12-27: the error screen is the loader-shaped card - ally wordmark, heading, message, Try Again", () => {
  const E = F("app", "error.tsx");
  assert.match(E, /className="working-overlay working-overlay-interactive" role="alert"/);
  assert.match(E, /ally-loader-logo ally-loader-logo-sm/);
  assert.match(E, /<strong className="ally-loader-h">Something went wrong<\/strong>/);
  assert.match(E, /Ally hit an unexpected error while drawing this screen\. Nothing you did was lost - your answers, likes and bookmarks are already saved\./);
  assert.match(E, /\{staleAction \? "Reload Ally" : "Try again"\}/);
  assert.match(E, /onClick=\{\(\) => \{/);
  /* 2026-12-27, second pass: this used to pin `retrying.current = true`
     and a ref read inside the effect. That implementation could never
     fire - a ref mutation re-runs no effect, and the effect was
     mount-only, so the timeout was never scheduled and Try again still
     did nothing. The retry is STATE now, which is what actually re-runs
     the effect; the behaviour asserted here is unchanged. */
  assert.match(E, /setRetrying\(true\);\s*\n\s*reset\(\);/);
  assert.match(E, /useEffect\(\(\) => \{\s*\n\s*if \(!retrying\) return;/,
    "the fallback must key off state, not a ref, or the effect never re-runs");
  assert.match(E, /setTimeout\(\(\) => window\.location\.reload\(\), 1500\);/,
    "if the error re-throws after reset, the boundary falls back to a full reload - Try again always visibly does something");
});

test("PM 2026-12-27: the Something-went-wrong screen never shows raw internal error text (e.g. the PRD 8.1 PickCard line)", () => {
  const E = F("app", "error.tsx");
  assert.ok(!/error\.message\}/.test(E), "error.message is never rendered on the error screen");
  assert.match(E, /was not found on the server/); // stale-action detection still uses the message internally
});

test("PM 2026-12-27: delete-then-re-signup with the same address REVIVES the account (no Something-went-wrong)", () => {
  const CB = F("app", "api", "auth", "google", "callback", "route.ts");
  assert.match(CB, /clearAccountDeletionStrict\(existing\.userId\)/);
  assert.match(CB, /store\.reviveAccount\(existing\.userId\)/);
  assert.match(CB, /fetchAccountDeletionStrict\(existing\.userId\)/);
  const P = F("lib", "persist.ts");
  assert.match(P, /export async function clearAccountDeletionStrict\(/);
  assert.match(P, /sbDeleteStrict\("account_deletions"/);
  assert.match(P, /deleted_at: null/);
  const S = F("lib", "store.ts");
  assert.match(S, /export function reviveAccount\(userId: string\)/);
});
