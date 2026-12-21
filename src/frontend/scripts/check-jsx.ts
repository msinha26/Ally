/* predev/prebuild guard: parse every .tsx under app/ and components/ with
   the shared JSX-aware checker (jsx-check.ts) and fail fast with file:line
   before Next's SWC reports the same imbalance as a cryptic
   "Unexpected token ... Expected jsx identifier". Run from src/frontend:
   node --experimental-strip-types scripts/check-jsx.ts */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { APP_DIR, COMPONENTS_DIR, check, checkHookOrder, parse, walk } from "./jsx-check.ts";

const files = [...walk(APP_DIR), ...walk(COMPONENTS_DIR)];
if (files.length === 0) {
  console.error(`check-jsx: no .tsx files found under ${APP_DIR} - path wrong`);
  process.exit(1);
}
const problems: string[] = [];
const hookProblems: string[] = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  /* Both passes run: parse() is the real TypeScript parser and is the one
     that cannot be fooled; check() is the counter, kept for its tag-aware
     messages. Either one failing fails the build. */
  const err = (await parse(src, f)) ?? check(src);
  if (err) problems.push(`${relative(process.cwd(), f)}: ${err}`);
  /* A hook below a conditional return type-checks perfectly and crashes
     the screen the moment the branch flips (PM 2026-12-21, the chatbot).
     Only worth asking of a file that runs in the browser. */
  if (src.includes('"use client"')) {
    for (const bad of await checkHookOrder(src, f))
      hookProblems.push(`${relative(process.cwd(), f)}:${bad}`);
  }
}
if (hookProblems.length) {
  console.error(
    "check-jsx: a hook is called after a conditional return. React matches hooks by\n" +
      "position, so the component crashes the first time that branch is taken\n" +
      '("React has detected a change in the order of Hooks"). Move every hook above\n' +
      "the return:\n" + hookProblems.join("\n")
  );
  process.exit(1);
}
if (problems.length) {
  console.error(
    `check-jsx: syntax error (would fail \`next dev\` compile even though the .ts suite passes):\n` +
      problems.join("\n")
  );
  process.exit(1);
}
console.log(`check-jsx: ${files.length} .tsx files parse clean, hooks in order`);
