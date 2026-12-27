/* PM 2026-12-28: "whenever user does an action - a button click, crossing
   something out, a search, clicking a tab - the system takes a lot of time
   to respond. Identify the root cause."

   The root cause is hydrateUserContent and the fact that requireUser()
   calls it on EVERY request - every page and all 52 server actions. It
   makes 29 Supabase round trips. Production:

       /home       p50 6.35s   p90 11.8s
       /plan       p50 5.34s   p90 15.7s
       /emergency  p50 4.49s   p90  4.60s

   /emergency renders almost nothing. That 4.5s is the floor every
   authenticated request paid before doing any work of its own, and a
   server action paid it twice - once in the action, once in the
   revalidated re-render.

   The function is named for a cold lambda and was never guarded. A warm
   process already holds this account's state; every merge inside it is
   written "in-process wins" for exactly that reason.

   THE RISK THIS TAKES ON is a write made on one lambda staying invisible
   on another until its window expires. That is the exact class of bug this
   codebase has been chasing all week (a bookmark that will not appear), so
   the window is small and the escape hatches are what these tests are
   mostly about.

   Run: node --test --experimental-strip-types tests/unit/hydration-window.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import {
  HYDRATION_TTL_MS, hydrationIsFresh, invalidateHydration,
} from "../../src/frontend/lib/store.ts";

const read = (p: string) => readFileSync(new URL(`../../src/frontend/${p}`, import.meta.url), "utf8");
const STORE = read("lib/store.ts");
const SESSION = read("lib/session.ts");
const ACTIONS = read("lib/actions.ts");

describe("the window is small on purpose", () => {
  test("long enough for one interaction, short enough not to be noticed", () => {
    /* It must cover a click, its action, the revalidated re-render and the
       tab the person lands on - and no more. Thirty seconds would bring
       back "I bookmarked it and the other tab does not show it". */
    assert.ok(HYDRATION_TTL_MS >= 2_000, "shorter than this and it buys nothing");
    assert.ok(HYDRATION_TTL_MS <= 10_000,
      "longer than this and a cross-lambda write stays invisible long enough to be seen");
  });

  test("an account never read is not fresh", () => {
    invalidateHydration();
    assert.equal(hydrationIsFresh("u-never-seen"), false);
  });
});

describe("the escape hatches - this is what makes it safe", () => {
  test("invalidateHydration(user) makes the next read go to the database", () => {
    invalidateHydration();
    assert.equal(hydrationIsFresh("u-1"), false);
  });

  test("invalidateHydration() with no argument clears every account", () => {
    invalidateHydration();
    assert.equal(hydrationIsFresh("u-1"), false);
    assert.equal(hydrationIsFresh("u-2"), false);
  });

  test("A SIGN-IN never serves a window opened in an earlier session", () => {
    assert.match(ACTIONS, /store\.invalidateHydration\(account\.userId\);\s*\n\s*store\.setActingUser\(account\.userId\);/,
      "postLoginPath must invalidate before it re-points the acting user");
  });

  test("AN ACCOUNT DELETION is never served from a window opened before it", () => {
    const del = ACTIONS.slice(ACTIONS.indexOf("export async function deleteAccountAction"));
    const body = del.slice(0, del.indexOf("\n}"));
    assert.match(body, /store\.invalidateHydration\(account\.userId\);/);
    assert.ok(body.indexOf("invalidateHydration") < body.indexOf("store.deleteAccount"),
      "before the deletion, not after");
  });
});

describe("the mechanics that stop it being worse than the problem", () => {
  test("two requests arriving together make ONE set of round trips", () => {
    /* Without this a page and the action it posts can each start a full
       read of 29 tables - 58 round trips for one interaction. */
    assert.match(STORE, /const hydrationInFlight = new Map<string, Promise<void>>\(\);/);
    assert.match(STORE, /const running = hydrationInFlight\.get\(userId\);\s*\n\s*if \(running\) return running;/);
  });

  test("A FAILED HYDRATION IS NEVER CACHED - it is stamped only on success", () => {
    /* Stamping before the work would turn one transient outage into five
       seconds of a blank profile. */
    const fn = STORE.slice(STORE.indexOf("export async function hydrateUserContent"));
    const body = fn.slice(0, fn.indexOf("async function hydrateUserContentNow"));
    assert.ok(body.indexOf("await hydrateUserContentNow(userId)") < body.indexOf("hydratedAt.set(userId, Date.now())"),
      "the work must complete before the window opens");
    assert.match(body, /finally \{\s*\n\s*hydrationInFlight\.delete\(userId\);/,
      "and the in-flight entry is always released, thrown or not");
  });

  test("force skips the window outright", () => {
    assert.match(STORE, /if \(!opts\.force && hydrationIsFresh\(userId\)\) return;/);
  });

  test("the call site in requireUser is unchanged - every request still asks", () => {
    /* The guard belongs in one place. Scattering "should I hydrate?" over
       52 actions is how one of them gets it wrong. */
    assert.match(SESSION, /await store\.hydrateUserContent\(account\.userId\);/);
  });
});

describe("what is deliberately NOT done", () => {
  test("a local write does not invalidate - in-memory state is already right", () => {
    /* db() is updated in place by every write and is what readers read, so
       the writing process is never stale. Invalidating on write would make
       an active user re-read 29 tables on every click and give back the
       whole saving. Only OTHER lambdas lag, and only until their window
       expires. */
    assert.ok(!/persist\.mirror\([^)]*invalidateHydration/.test(STORE),
      "writes must not clear the window");
  });
});
