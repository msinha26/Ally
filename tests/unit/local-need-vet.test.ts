/* PM 2026-12-24: the AI reads an ask-locals question and decides whether a
   LOCAL can add anything the public internet cannot. Public facts -> not
   sent to locals (Home chat instead); contacts / unlisted skills / local
   lived experience -> sent. Safety never fails open. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "src/frontend");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const PROMPT = read("lib/prompts/local-need.v1.md");
const COMPOSE = read("lib/prompts/compose.ts");
const VET = read("lib/localNeedVet.ts");
const ACTIONS = read("lib/actions.ts");
const ASKPAGE = read("app/(app)/ask/page.tsx");

describe("local-need.v1 is the live prompt and teaches the public-vs-local rule", () => {
  test("pointer", () => {
    assert.match(COMPOSE, /LOCAL_NEED_PROMPT = "local-need\.v1\.md"/);
  });
  test("public examples refused, local examples allowed", () => {
    assert.match(PROMPT, /What is the weather today\?" -> \{"ok": false, "reason": "public"\}/);
    assert.match(PROMPT, /who is the Prime Minister of India\?" -> \{"ok": false, "reason": "public"\}/);
    assert.match(PROMPT, /connect with some music director\?"\s*\n?\s*-> \{"ok": true, "reason": "local"\}/);
    assert.match(PROMPT, /trigonometry[^"]*"\s*\n?\s*-> \{"ok": true, "reason": "local"\}/);
    assert.match(PROMPT, /Is 4th Street safe at night\?" -> \{"ok": true, "reason": "local"\}/);
  });
  test("safety outranks everything; inappropriate is never called public", () => {
    assert.match(PROMPT, /INAPPROPRIATE is its own verdict, never "public"/);
    assert.match(PROMPT, /anyone want to help me beat someone up\?" -> \{"ok": false, "reason": "inappropriate", "category": "violence"\}/);
  });
});

describe("vetLocalNeedWithAI verdict shapes", () => {
  test("fail-open when unread, refuse public/dating/inappropriate when read", () => {
    assert.match(VET, /if \(parsed\.ok === true\) return \{ ok: true, read: true, reason: "local" \};/);
    assert.match(VET, /if \(parsed\.reason === "inappropriate"\)/);
    assert.match(VET, /if \(parsed\.reason === "dating"\)/);
    assert.match(VET, /reason: "public",/);
    assert.match(VET, /catch \{\s*\n\s*return \{ ok: true, read: false \};/, "model unreachable -> fail open to the keyword router");
  });
});

describe("askAction gates general asks with safety + AI local-need", () => {
  test("offline safety first, then AI local-need for non-housing/non-company asks", () => {
    const iSafety = ACTIONS.indexOf("const safetyAsk = rules.vetAddition(questionText);");
    const iAi = ACTIONS.indexOf("const localVet = await localNeedVet.vetLocalNeedWithAI(questionText);");
    const iCreate = ACTIONS.indexOf("store.createRequest({");
    assert.ok(iSafety !== -1 && iAi !== -1 && iCreate !== -1, "all three present in askAction");
    assert.ok(iSafety < iAi && iAi < iCreate, "safety -> AI local-need -> createRequest, in order");
    assert.match(ACTIONS, /if \(!kindOverride\) \{\s*\n\s*const localVet/, "the AI gate applies only to general asks");
  });
  test("refusals ride back with ?error=&why=&q= so the question is kept", () => {
    assert.match(ACTIONS, /redirect\(`\/ask\?error=\$\{localVet\.reason\}&why=\$\{encodeURIComponent\(localVet\.message\)\}&q=/);
    assert.match(ACTIONS, /redirect\(`\/ask\?error=inappropriate&why=/);
  });
});

describe("the ask page shows the notice and keeps the typed question", () => {
  test("error notice renders with why, textarea prefills from q", () => {
    assert.match(ASKPAGE, /\{error && \(\s*\n\s*<div role="alert"/);
    assert.match(ASKPAGE, /defaultValue=\{q \? decodeURIComponent\(q\) : ""\}/);
  });
});
