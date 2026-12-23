import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/* Shared JSX-aware bracket/tag checker, extracted verbatim from
   tests/unit/jsx.test.ts so the unit suite and the predev/prebuild CLI
   (scripts/check-jsx.ts) can never drift apart. It exists because the
   node --test suite only parses .ts, never .tsx, so a JSX imbalance used
   to slip through every green run and surface only in the PM's dev server
   as "Unexpected token ... Expected jsx identifier". */

export const APP_DIR = resolve(import.meta.dirname, "..", "app");

export const COMPONENTS_DIR = resolve(APP_DIR, "..", "components");

export const JSX_PRECEDERS = new Set([
  "(", "return", "?", ":", "&&", "||", "=>", ",", "[", "{", "=", ">", "!", "}",
  "text", "opentag", "selfclosetag", "closetag",
]);

export function check(src: string): string | null {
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
            /* COMMENTS FIRST. Found 2026-12-14: a block comment inside an
               attribute expression containing an apostrophe ("Ally's")
               made the scanner below treat that apostrophe as the start
               of a string, swallow the rest of the expression looking for
               its close, and report a bogus "close ')' but inside JSX
               tag". The real TypeScript parser said the file was clean,
               so this was a FALSE POSITIVE that still failed the build -
               the one failure mode a predev guard must not have. The tag
               scanner above already skipped comments; this one did not. */
            if (src[e] === "/" && src[e + 1] === "*") {
              const close = src.indexOf("*/", e + 2);
              if (close === -1) { e = n; break; }
              line += src.slice(e, close).split("\n").length - 1;
              e = close + 2; continue;
            }
            if (src[e] === "/" && src[e + 1] === "/") {
              const nl = src.indexOf("\n", e);
              if (nl === -1) { e = n; break; }
              e = nl; continue;
            }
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

export function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (e.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/* The authoritative pass. check() above is a bracket/tag counter, and a
   counter is structurally blind to a whole class of real compile errors:
   on 2026-12-10 app/onboarding/page.tsx closed a block comment INSIDE an
   onChange body with a close-comment followed by a brace - the JSX-child
   comment idiom, which is correct only for a comment that is itself a JSX
   child. That stray brace closed the arrow body early, so the rest of the
   element parsed as JSX text and `next dev` failed with "Unexpected token
   `div`. Expected jsx identifier" - yet the brace totals still balanced,
   so check() returned clean and the guard reported "75 .tsx files parse
   clean" while head was genuinely broken. parse() asks the real
   TypeScript parser instead, so the guard can no longer give a false
   all-clear. The counter is kept because its messages name the offending
   tag and line. */
export async function parse(src: string, file: string): Promise<string | null> {
  const ts = (await import("typescript")).default;
  const { diagnostics } = ts.transpileModule(src, {
    fileName: file.endsWith(".tsx") ? file : `${file}.tsx`,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext },
  });
  const syntactic = (diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (syntactic.length === 0) return null;
  const d = syntactic[0];
  const where = d.file && d.start !== undefined
    ? `line ${d.file.getLineAndCharacterOfPosition(d.start).line + 1}`
    : "unknown line";
  return `${where}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
}

/* ------------------------------------------------- hooks after a return --- */

/**
 * A hook called BELOW a conditional return.
 *
 * PM report 2026-12-21: clicking the collapsed chatbot replaced Home with
 * "Something went wrong", and the console said
 *
 *     React has detected a change in the order of Hooks called by
 *     HomeChatbot ... Previous render 2. undefined, Next render 2.
 *     useOptimistic
 *
 * HomeChatbot returned the collapsed card early, above useOptimistic,
 * useRef and useEffect - so a shut chatbot ran one hook and an open one
 * ran five. React matches hooks by POSITION across renders, so a count
 * that changes between two renders of the same component is fatal.
 *
 * This is the rule ESLint's react-hooks plugin enforces; the project has
 * no ESLint (next, react and react-dom are the only dependencies), and
 * `tsc` cannot see it either - the code type-checks perfectly. So it is
 * checked here, on the real TypeScript AST, in the guard that already
 * runs before every `npm run dev`. A grep cannot do this honestly: it has
 * to know which returns are conditional and which function body a call
 * belongs to.
 */
export async function checkHookOrder(src: string, file: string): Promise<string[]> {
  const ts = (await import("typescript")).default;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX);
  const out: string[] = [];

  const isHookCall = (n: import("typescript").Node): string | null =>
    ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)
      ? n.expression.text
      : null;

  /** Does this subtree return, without crossing into a nested function? */
  const returnsInside = (n: import("typescript").Node): boolean => {
    let found = false;
    const look = (x: import("typescript").Node) => {
      if (found || isFunctionLike(x)) return;
      if (ts.isReturnStatement(x)) { found = true; return; }
      ts.forEachChild(x, look);
    };
    ts.forEachChild(n, look);
    return found;
  };

  function isFunctionLike(n: import("typescript").Node): boolean {
    return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n)
      || ts.isMethodDeclaration(n);
  }

  /** Walk ONE function body: hooks in order, and where the first
      conditional return sits. A nested function starts its own scope. */
  const walkBody = (body: import("typescript").Node) => {
    let barrier: number | null = null;
    const visit = (n: import("typescript").Node) => {
      if (isFunctionLike(n)) { scan(n); return; }   /* its own scope */
      if (ts.isIfStatement(n) && returnsInside(n) && barrier === null) barrier = n.getStart(sf);
      const hook = isHookCall(n);
      if (hook && barrier !== null && n.getStart(sf) > barrier) {
        const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
        out.push(`${line + 1}: ${hook}() is called after a conditional return`);
      }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(body, visit);
  };

  const scan = (n: import("typescript").Node) => {
    const body = (n as { body?: import("typescript").Node }).body;
    if (body && ts.isBlock(body as never)) walkBody(body);
    else if (body) ts.forEachChild(body, (c) => { if (isFunctionLike(c)) scan(c); });
  };

  const top = (n: import("typescript").Node) => {
    if (isFunctionLike(n)) scan(n);
    ts.forEachChild(n, top);
  };
  ts.forEachChild(sf, top);
  return out;
}
