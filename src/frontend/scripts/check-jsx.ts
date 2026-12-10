/* predev/prebuild guard: parse every .tsx under app/ and components/ with
   the shared JSX-aware checker (jsx-check.ts) and fail fast with file:line
   before Next's SWC reports the same imbalance as a cryptic
   "Unexpected token ... Expected jsx identifier". Run from src/frontend:
   node --experimental-strip-types scripts/check-jsx.ts */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { APP_DIR, COMPONENTS_DIR, check, walk } from "./jsx-check.ts";

const files = [...walk(APP_DIR), ...walk(COMPONENTS_DIR)];
if (files.length === 0) {
  console.error(`check-jsx: no .tsx files found under ${APP_DIR} - path wrong`);
  process.exit(1);
}
const problems: string[] = [];
for (const f of files) {
  const err = check(readFileSync(f, "utf8"));
  if (err) problems.push(`${relative(process.cwd(), f)}: ${err}`);
}
if (problems.length) {
  console.error(
    `check-jsx: JSX imbalance (would fail \`next dev\` compile even though the .ts suite passes):\n` +
      problems.join("\n")
  );
  process.exit(1);
}
console.log(`check-jsx: ${files.length} .tsx files parse clean`);
