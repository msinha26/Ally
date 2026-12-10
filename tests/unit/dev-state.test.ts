/* A sign-up must outlive the dev server.
 *
 * PM 2026-12-08: "If user has already signed up with onboarding done, the
 * user mist be allowed to login the same email. Fix the login flow."
 *
 * Measured before changing anything: the same account and password gave
 * login 303 -> /home 200 before a restart, and error=mismatch -> /home 307
 * after one. Nothing was wrong with the login flow — the ACCOUNT was gone.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...p: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", ...p), "utf8");
const DEV = F("lib", "devState.ts");
const STORE = F("lib", "store.ts");

describe("the dev store snapshot", () => {
  test("the store loads it, hydrated over fresh defaults, before building an empty one", () => {
    /* PM 2026-12-10: a snapshot written before a newer key existed must
       not break the boot (the dev server's GET /plan 500), and the
       signed-up account must still survive the boot (PM 2026-12-08), so
       the loaded snapshot is merged over the fresh build: its own keys
       win, predated keys get the defaults. */
    assert.match(STORE, /loadDevState<Partial<State>>\(\)/);
    assert.match(STORE, /loaded \? hydrateLoadedState\(loaded\) : build\(\)/);
    assert.match(STORE, /export function hydrateLoadedState\(loaded: Partial<State>\): State/);
    assert.match(STORE, /return \{ \.\.\.build\(\), \.\.\.loaded \};/);
    assert.match(STORE, /startDevStateSnapshots\(\(\) => g\.__allyState\)/);
  });

  test("DISABLED in production — the real server owns Postgres", () => {
    assert.match(DEV, /process\.env\.NODE_ENV !== "production"/);
  });

  test("DISABLED under the test runner, or a suite would overwrite it", () => {
    /* Every test calls resetStore(). Without this guard a suite run would
       write ITS state to disk and the next dev boot would come up inside
       a half-finished fixture. */
    assert.match(DEV, /const underTest =/);
    assert.match(DEV, /process\.argv\.includes\("--test"\)/);
    assert.match(DEV, /!underTest/);
  });

  test("a stale snapshot is ignored, never migrated", () => {
    assert.match(DEV, /const VERSION = \d+;/);
    assert.match(DEV, /parsed\.version !== VERSION \|\| !parsed\.state\) return null/);
  });

  test("every read and write is wrapped, so a bad file cannot break a boot", () => {
    assert.equal((DEV.match(/catch \{/g) ?? []).length, 3, "load, the flush, and starting it");
  });

  test("written atomically, so a restart mid-write finds a whole file", () => {
    assert.match(DEV, /writeFileSync\(TMP, raw, "utf8"\);\s*\n\s*renameSync\(TMP, FILE\);/);
  });

  test("an idle process does no disk writes", () => {
    assert.match(DEV, /if \(raw === lastWritten\) return;/);
  });

  test("the interval never holds the process open", () => {
    assert.match(DEV, /timer\.unref\?\.\(\)/);
  });

  test("it is gitignored — it holds real sign-ups and password hashes", () => {
    const ignore = readFileSync(join(import.meta.dirname, "..", "..", ".gitignore"), "utf8");
    assert.match(ignore, /^\.ally-dev-state\.json$/m);
    assert.match(ignore, /^\.ally-dev-state\.json\.tmp$/m);
  });

  test("it stores HASHES, never a password — the module says so", () => {
    /* The sentence wraps in the source. */
    assert.match(DEV, /scrypt password HASHES, never a\s+\*?\s*password/);
  });
});
