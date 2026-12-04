import { test } from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 8.56.26 PM.png":
   Next.js failed to compile with "Unexpected token 'div'. Expected jsx
   identifier" in app/onboarding/page.tsx. The unit suite (node --test) only
   parses .ts, never .tsx, so a JSX imbalance slipped through every green run.
   This test parses every .tsx under src/frontend/app with a JSX-aware
   bracket/tag checker so that class of error is caught in the suite, not by
   the PM's dev server. */

const APP_DIR = resolve(import.meta.dirname, "..", "..", "src", "frontend", "app");

const JSX_PRECEDERS = new Set([
  "(", "return", "?", ":", "&&", "||", "=>", ",", "[", "{", "=", ">", "!", "}",
  "text", "opentag", "selfclosetag", "closetag",
]);

function check(src: string): string | null {
  const n = src.length;
  let i = 0;
  let line = 1;
  // entries: { kind: "expr", ch, line } | { kind: "tag", name, line }
  const stack: Array<{ kind: string; ch?: string; name?: string; line: number }> = [];
  let prev = "";
  let inExpr = true;
  const peek = () => (stack.length ? stack[stack.length - 1] : null);

  while (i < n) {
    const c = src[i];
    if (c === "\n") { line += 1; i += 1; continue; }
    if (c === " " || c === "\t" || c === "\r") { i += 1; continue; }
    if (c === "/" && src[i + 1] === "/") {
      const j = src.indexOf("\n", i); i = j === -1 ? n : j; continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const j = src.indexOf("*/", i + 2);
      if (j === -1) return `line ${line}: unterminated block comment`;
      line += src.slice(i, j).split("\n").length - 1;
      i = j + 2; continue;
    }
    if ((c === "'" || c === '"') && inExpr) {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === "\\") j += 1;
        if (src[j] === "\n") line += 1;
        j += 1;
      }
      if (j >= n) return `line ${line}: unterminated string`;
      i = j + 1; prev = "str"; continue;
    }
    if (c === "`") {
      let j = i + 1; let depth = 0;
      while (j < n) {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "\n") line += 1;
        if (src[j] === "$" && src[j + 1] === "{") { depth += 1; j += 2; continue; }
        if (depth && src[j] === "}") { depth -= 1; j += 1; continue; }
        if (depth === 0 && src[j] === "`") break;
        j += 1;
      }
      if (j >= n) return `line ${line}: unterminated template literal`;
      i = j + 1; prev = "str"; continue;
    }
    if (c === "<" && src[i + 1] === "/") {
      const j = src.indexOf(">", i);
      if (j === -1) return `line ${line}: unterminated close tag`;
      const name = src.slice(i + 2, j).trim();
      const t = peek();
      if (!t || t.kind !== "tag") return `line ${line}: close tag </${name}> with nothing open`;
      if (t.name !== name) return `line ${line}: close tag </${name}> but open tag is <${t.name}> from line ${t.line}`;
      stack.pop();
      inExpr = !stack.some((e) => e.kind === "tag");
      i = j + 1; prev = "closetag"; continue;
    }
    if (c === "<" && src[i + 1] === ">" && JSX_PRECEDERS.has(prev)) {
      stack.push({ kind: "tag", name: "", line });
      inExpr = false; prev = "opentag"; i += 2; continue;
    }
    if (c === "<" && /[A-Za-z]/.test(src[i + 1] ?? "") && JSX_PRECEDERS.has(prev)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_.:\-]/.test(src[j])) j += 1;
      const name = src.slice(i + 1, j);
      let k = j; let selfclose = false; let bad = "";
      while (k < n) {
        const ch = src[k];
        if (ch === "\n") line += 1;
        if (ch === "/" && src[k + 1] === "*") {
          const e = src.indexOf("*/", k + 2);
          if (e === -1) { bad = `line ${line}: unterminated comment in <${name}`; break; }
          line += src.slice(k, e).split("\n").length - 1;
          k = e + 2; continue;
        }
        if (ch === "'" || ch === '"') {
          let e = k + 1;
          while (e < n && src[e] !== ch) {
            if (src[e] === "\\") e += 1;
            if (src[e] === "\n") line += 1;
            e += 1;
          }
          k = e + 1; continue;
        }
        if (ch === "{") {
          let d = 1; let e = k + 1;
          while (e < n && d) {
            if (src[e] === "{") d += 1;
            else if (src[e] === "}") d -= 1;
            else if (src[e] === "\n") line += 1;
            else if (src[e] === "'" || src[e] === '"' || src[e] === "`") {
              const q = src[e]; e += 1;
              while (e < n && src[e] !== q) {
                if (src[e] === "\\") e += 1;
                if (src[e] === "\n") line += 1;
                e += 1;
              }
            }
            e += 1;
          }
          if (d) { bad = `line ${line}: unterminated attribute expression in <${name}`; break; }
          k = e; continue;
        }
        if (ch === ">") break;
        if (ch === "/" && src[k + 1] === ">") { selfclose = true; break; }
        k += 1;
      }
      if (bad) return bad;
      if (k >= n) return `line ${line}: unterminated open tag <${name}`;
      if (!selfclose) stack.push({ kind: "tag", name, line });
      i = k + (selfclose ? 2 : 1);
      prev = selfclose ? "selfclosetag" : "opentag";
      if (!selfclose) inExpr = false;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") {
      stack.push({ kind: "expr", ch: c, line });
      inExpr = true; prev = c; i += 1; continue;
    }
    if (c === ")" || c === "]" || c === "}") {
      const t = peek();
      if (!t || t.kind === "tag")
        return `line ${line}: close '${c}' but ${t ? `inside JSX tag <${t.name}>` : "stack empty"}`;
      const pair = t.ch === "(" ? ")" : t.ch === "[" ? "]" : "}";
      if (pair !== c) return `line ${line}: close '${c}' but open is '${t.ch}' from line ${t.line}`;
      stack.pop();
      inExpr = !stack.some((e) => e.kind === "tag");
      prev = c; i += 1; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$.]/.test(src[j])) j += 1;
      prev = inExpr ? src.slice(i, j) : "text";
      i = j; continue;
    }
    if (["=>", "&&", "||", "?."].includes(src.slice(i, i + 2))) { prev = src.slice(i, i + 2); i += 2; continue; }
    prev = c; i += 1;
  }
  if (stack.length) {
    const e = stack[stack.length - 1];
    return e.kind === "tag"
      ? `UNCLOSED tag <${e.name}> opened at line ${e.line}`
      : `UNCLOSED '${e.ch}' opened at line ${e.line}`;
  }
  return null;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (e.endsWith(".tsx")) out.push(p);
  }
  return out;
}

test("every onboarding .tsx parses with balanced JSX brackets and tags", () => {
  const files = walk(APP_DIR);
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
