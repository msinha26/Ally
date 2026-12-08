/* The in-memory store, kept across a dev-server restart.
 *
 * PM 2026-12-08: "If user has already signed up with onboarding done, the
 * user mist be allowed to login the same email. Fix the login flow."
 *
 * Measured before changing anything. The same account, the same password:
 *
 *   before a restart   login 303 -> /home 200
 *   after  a restart   error=mismatch -> /home 307
 *
 * Nothing was wrong with the login flow. The ACCOUNT was gone. The whole
 * store lives on globalThis (store.ts), lib/persist.ts is write-only -
 * every export is persistX, nothing reads back - and a fresh process
 * builds an empty one. So every sign-up died with the server, and each
 * restart I did while testing silently locked the PM out of the account
 * they had just onboarded.
 *
 * DEVELOPMENT ONLY, and hard-disabled in production, where the real app
 * server owns Postgres (HLD section 4) and none of this exists. It is a
 * snapshot of the same object the process already holds, written to a
 * gitignored file beside the app.
 *
 * On what is in it: the accounts carry scrypt password HASHES, never a
 * password - the same thing a database column would hold. It sits on the
 * developer's own machine, is gitignored, and is deleted by `rm`. It is
 * not a backup and nothing reads it but this file.
 *
 * Two guards, because a stale snapshot must never break a boot:
 *   - a VERSION. A file written by an older shape of the store is
 *     ignored, not migrated, and the process starts clean.
 *   - every read and write is wrapped. A missing, locked, truncated or
 *     half-written file leaves the app exactly as it was without it.
 */

import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

/** Bump when the State shape changes, so an old file is ignored. */
const VERSION = 1;
const FILE = join(process.cwd(), ".ally-dev-state.json");
const TMP = `${FILE}.tmp`;
const FLUSH_MS = 2000;

/* Never in production, never under the test runner, and switchable off.
   The test guard matters: every test calls resetStore(), so without it a
   suite run would write ITS state to disk and the next dev boot would
   come up inside a half-finished test fixture. */
const underTest =
  process.env.NODE_ENV === "test" ||
  process.argv.includes("--test") ||
  process.argv.some((a) => a.endsWith(".test.ts"));

const enabled =
  process.env.NODE_ENV !== "production" &&
  process.env.ALLY_DEV_STATE !== "off" &&
  !underTest;

/** The snapshot as last written, so an idle process does no disk writes. */
let lastWritten = "";
let timer: ReturnType<typeof setInterval> | null = null;

/** The saved state, or null for "start fresh". Never throws. */
export function loadDevState<T>(): T | null {
  if (!enabled) return null;
  try {
    const raw = readFileSync(FILE, "utf8");
    const parsed = JSON.parse(raw) as { version?: number; state?: T };
    if (parsed.version !== VERSION || !parsed.state) return null;
    lastWritten = raw;
    return parsed.state;
  } catch {
    return null;
  }
}

/**
 * Start writing the snapshot, at most every FLUSH_MS and only when it has
 * actually changed.
 *
 * Written to a temp file and RENAMED over the real one: a rename is
 * atomic, so a restart that lands mid-write finds either the old complete
 * file or the new one, never half of either.
 */
export function startDevStateSnapshots(read: () => unknown): void {
  if (!enabled || timer) return;
  try {
    timer = setInterval(() => {
      try {
        const raw = JSON.stringify({ version: VERSION, state: read() });
        if (raw === lastWritten) return;
        writeFileSync(TMP, raw, "utf8");
        renameSync(TMP, FILE);
        lastWritten = raw;
      } catch {
        /* Disk full, read-only checkout, a value that will not serialise:
           none of it is worth taking the app down for. */
      }
    }, FLUSH_MS);
    /* Node keeps the process alive for a pending interval; this must not
       be the thing holding a dev server open. */
    timer.unref?.();
  } catch {
    timer = null;
  }
}
