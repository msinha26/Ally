/* PM report 2026-12-21, with the console open: clicking the collapsed
   chatbot replaced the Home screen with "Something went wrong".

     React has detected a change in the order of Hooks called by
     HomeChatbot. This will lead to bugs and errors if not fixed.
         Previous render      Next render
     1.  useState             useState
     2.  undefined            useOptimistic

   HomeChatbot returned the collapsed card early, ABOVE useOptimistic,
   useRef and useEffect - so a shut chatbot ran one hook and an open one
   ran five. React matches hooks by POSITION across renders, so a count
   that changes between two renders of the same component is fatal.

   It arrived with the optimistic echo on 2026-12-20 (PM: "When user
   types any question in chatbot and hits enter, question should be
   visible immediately"): the new hook was written beside the code that
   uses it, which was below the early return.

   NEITHER EXISTING GUARD COULD SEE IT. `tsc --noEmit` passes - the code
   is perfectly typed - and the project has no ESLint, so the
   react-hooks plugin that exists for exactly this was never there to
   run. The check now lives on the real TypeScript AST in
   scripts/jsx-check.ts, inside the guard that already runs before every
   `npm run dev`, and these tests exercise that checker rather than
   grepping the file - a grep has to know which returns are conditional
   and which function body a call belongs to, and cannot.

   Run: node --test tests/unit/chatbot-hook-order.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkHookOrder } from "../../src/frontend/scripts/jsx-check.ts";

const SRC = join(import.meta.dirname, "..", "..", "src", "frontend");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8");

describe("the checker finds the defect it was written for", () => {
  /* HomeChatbot as it was when the screen crashed. */
  const BROKEN = `"use client";
import { useState, useOptimistic, useRef, useEffect } from "react";
export default function HomeChatbot({ open, messages }: { open: boolean; messages: string[] }) {
  const [question, setQuestion] = useState("");
  if (!open) {
    return <button type="submit">Ask Ally</button>;
  }
  const [shown, echo] = useOptimistic(messages, (c: string[], t: string) => [...c, t]);
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { endRef.current?.scrollIntoView(); }, [shown.length]);
  return <div ref={endRef}>{shown.length}{question}{String(echo)}</div>;
}`;

  test("all three hooks below the return are named, with their lines", async () => {
    const found = await checkHookOrder(BROKEN, "HomeChatbot.tsx");
    assert.equal(found.length, 3, found.join(" | "));
    for (const hook of ["useOptimistic", "useRef", "useEffect"])
      assert.ok(found.some((f) => f.includes(hook)), `${hook} was not reported`);
    assert.match(found[0]!, /^\d+: /, "a line number, so it can be jumped to");
  });

  test("and says nothing once the return moves below the hooks", async () => {
    const fixed = BROKEN
      .replace("  if (!open) {\n    return <button type=\"submit\">Ask Ally</button>;\n  }\n", "")
      .replace("  return <div ref={endRef}>",
               "  if (!open) {\n    return <button type=\"submit\">Ask Ally</button>;\n  }\n  return <div ref={endRef}>");
    assert.deepEqual(await checkHookOrder(fixed, "HomeChatbot.tsx"), []);
  });

  test("a return inside a NESTED function is not the component's return", async () => {
    /* The reason this is an AST check and not a grep: a callback that
       returns early says nothing about the component's hook order. */
    const fine = `"use client";
import { useState, useRef } from "react";
export default function C({ rows }: { rows: number[] }) {
  const [a] = useState(0);
  const mapped = rows.map((x) => { if (x > 1) { return x; } return 0; });
  const ref = useRef<HTMLDivElement | null>(null);
  return <div ref={ref}>{a}{mapped.length}</div>;
}`;
    assert.deepEqual(await checkHookOrder(fine, "C.tsx"), []);
  });

  test("an unconditional early return is not a barrier either", async () => {
    const fine = `"use client";
import { useState } from "react";
export default function C() {
  const [a] = useState(0);
  return <div>{a}</div>;
}`;
    assert.deepEqual(await checkHookOrder(fine, "C.tsx"), []);
  });
});

describe("the live code is clean, and stays clean", () => {
  test("THE REPORTED COMPONENT", async () => {
    assert.deepEqual(await checkHookOrder(read("components", "HomeChatbot.tsx"), "HomeChatbot.tsx"), []);
  });

  test("the shut state still returns early - the fix moved it, not removed it", () => {
    /* 2026-12-21: shut (or nothing said yet) is now the capsule alone,
       the bar the PM's screenshot docks at the foot of Home. Still an
       early return, and still below every hook. */
    const text = read("components", "HomeChatbot.tsx");
    /* 2026-12-27: the TEST is the same - one early return, below every
       hook. Only what it reads changed. It was `shown.length === 0`, the
       SERVER's message list, so the panel reopened itself whenever that
       list came back non-empty and Dismiss appeared not to work. The
       condition is the optimistic echo now (`thinking`), which hydration
       cannot revive. Asserted as "returns capsule when shut and nothing
       is in flight" rather than as one exact spelling. */
    assert.match(text, /if \(!open && !thinking\) return capsule;/,
      "a shut chatbot with nothing in flight is a single bar, not the whole card");
    assert.ok(text.indexOf("useOptimistic(") < text.indexOf("if (!open && !thinking) return capsule;"),
      "every hook above the return");
    assert.match(text, /EVERY HOOK ABOVE THIS LINE/, "and the reason, where the next edit happens");
  });

  test("every client component under components/", async () => {
    const offenders: string[] = [];
    for (const f of readdirSync(join(SRC, "components")).filter((x) => x.endsWith(".tsx"))) {
      const text = read("components", f);
      if (!text.includes('"use client"')) continue;
      for (const bad of await checkHookOrder(text, f)) offenders.push(`${f}:${bad}`);
    }
    assert.deepEqual(offenders, []);
  });
});

describe("the guard runs before the dev server, where it would have caught this", () => {
  test("check-jsx calls it, and fails the run on a finding", () => {
    const guard = read("scripts", "check-jsx.ts");
    assert.match(guard, /await checkHookOrder\(src, f\)/);
    assert.match(guard, /if \(hookProblems\.length\) \{[\s\S]*?process\.exit\(1\)/);
    assert.match(guard, /src\.includes\('"use client"'\)/, "only code that runs in a browser");
  });

  test("it is wired to predev and prebuild, not just available", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    assert.match(pkg.scripts.predev!, /check-jsx/);
    assert.match(pkg.scripts.prebuild!, /check-jsx/);
  });
});
