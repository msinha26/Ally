import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 8.56.26 PM.png":
   Next.js failed to compile with "Unexpected token 'div'. Expected jsx
   identifier" in app/onboarding/page.tsx. The unit suite (node --test) only
   parses .ts, never .tsx, so a JSX imbalance slipped through every green run.
   This test parses every .tsx under src/frontend/app with a JSX-aware
   bracket/tag checker so that class of error is caught in the suite, not by
   the PM's dev server. */
import { APP_DIR, COMPONENTS_DIR, check, parse, walk } from "../../src/frontend/scripts/jsx-check.ts";

test("every app and components .tsx parses with balanced JSX brackets and tags", () => {
  const files = [...walk(APP_DIR), ...walk(COMPONENTS_DIR)];
  if (files.length === 0) throw new Error(`no .tsx files found under ${APP_DIR} - path wrong`);
  const problems: string[] = [];
  for (const f of files) {
    const err = check(readFileSync(f, "utf8"));
    if (err) problems.push(`${f}: ${err}`);
  }
  if (problems.length) {
    throw new Error(
      "JSX imbalance (would fail `next dev` compile even though the .ts suite passes):\n" +
      problems.join("\n")
    );
  }
});

test("the checker catches the exact imbalance from the PM's 8.56 PM screenshot", () => {
  const bug =
    "{q.type === \"place\" && (\n" +
    "  (pairKey) ? (\n" +
    "    <input value={current} />\n" +
    "  ) : (\n" +
    "  <>\n" +
    "    <select /><select />\n" +
    "  </>\n" +
    "  )}\n" +
    ")}\n";
  if (check(bug) === null) throw new Error("checker missed the )} )} imbalance pattern");
  if (check(bug.replace(")}\n)}", "))}\n")) !== null) {
    throw new Error("checker false-positives on the fixed ))} form");
  }
});

test("the 2026-12-10 10:17 AM build-error report site is pinned", () => {
  /* PM report 2026-12-10, screenshot "Screenshot 2026-12-10 at 10.17.50
     AM.png": Next.js "Failed to compile" with "Unexpected token `div`.
     Expected jsx identifier" at app/onboarding/page.tsx:715:1, absolute
     path /Users/mehasinha/Documents/ally~2/Ally/src/frontend/app/onboarding/page.tsx.
     PM instruction verbatim: "CONSTITUTIONAL INSTRUCTION - FIX EVERY BUG
     AFTER DOING REGRESSION TESTING." Regression check at head: the file at
     main is the version last touched 2026-12-09 (cc34573), which the dev
     server compiled and served after that; the only later commits are
     the 2026-12-10 hydration fix in store.ts plus tests and the changelog;
     every .tsx above parses clean; the error text is the same one reported
     2026-12-04 8.56 PM and fixed then. So the failing build ran from the
     stale ally~2 duplicate checkout, not from head. Pinned here so the
     exact reported site can never silently break: the file must start
     with "use client" and its component return must be the balanced
     return-( <div className="app"> ) block the error pointed at. */
  const f = resolve(APP_DIR, "onboarding", "page.tsx");
  const src = readFileSync(f, "utf8");
  assert.match(src.slice(0, 40), /^"use client";/, "onboarding/page.tsx must be a client component from line 1");
  assert.match(src, /return \(\s*\n\s*<div className="app">/, "the reported 715 return-JSX block must be intact");
  assert.equal(check(src), null, "onboarding/page.tsx must parse clean");
});

/* 2026-12-10 regression. The dev-server error reported since 2026-12-04
   ("Unexpected token `div`. Expected jsx identifier" at
   app/onboarding/page.tsx:715:1) was NOT the local ally-2 duplicate it had
   been attributed to: it was real at head. The area multi-select's onChange
   body closed a block comment with a close-comment plus a brace - the
   JSX-child comment idiom, valid only for a comment that is itself a JSX
   child - and that stray brace closed the arrow body early, so the rest of
   the element parsed as JSX text. `next build` failed; the brace totals
   still balanced, so the counter reported clean and the guard printed
   "75 .tsx files parse clean" over a broken tree. These pins hold both the
   fix and the guard that must now catch it. */
const BROKEN = [
  "export default function X() {",
  "  return (",
  "    <select onChange={(e) => {",
  "      const picked = 1;",
  "      /* a note *" + "/}",
  "      let next = picked;",
  "    }}>",
  "      <option value=\"a\">a</option>",
  "    </select>",
  "  );",
  "}",
].join("\n");

test("the real parser catches the stray comment-brace the counter cannot see", async () => {
  assert.equal(check(BROKEN), null, "the counter is blind here - the brace totals balance");
  const verdict = await parse(BROKEN, "broken.tsx");
  assert.ok(verdict, "the parser pass must reject it; a guard that cannot see this is worthless");
});

test("every app and components .tsx parses under the real TypeScript parser", async () => {
  const files = [...walk(APP_DIR), ...walk(COMPONENTS_DIR)];
  assert.ok(files.length > 0, "no .tsx found - path wrong");
  for (const f of files) {
    const verdict = await parse(readFileSync(f, "utf8"), f);
    assert.equal(verdict, null, `${f}: ${verdict}`);
  }
});

test("the area multi-select onChange body holds no stray comment-brace", () => {
  const page = readFileSync(join(APP_DIR, "onboarding/page.tsx"), "utf8");
  const strays: number[] = [];
  for (const m of page.matchAll(/\*\/\}/g)) {
    const open = page.lastIndexOf("/*", m.index);
    if (open === -1) continue;
    if (!page.slice(0, open).replace(/[ \t]+$/, "").endsWith("{")) {
      strays.push(page.slice(0, open).split("\n").length);
    }
  }
  assert.deepEqual(strays, [], `a comment closes with a brace outside JSX-child position at line(s) ${strays}`);
});
