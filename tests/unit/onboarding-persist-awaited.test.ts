import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// PM 2026-12-24: "WHY WASN'T DATA OF PIKU SHARMA PERSISTED?" — draft/complete
// queued their Supabase writes on the fire-and-forget mirror and answered
// immediately; Netlify froze the lambda right after the response, killing
// the queued writes. Both routes must now AWAIT the mirror before responding.
test("onboarding draft route awaits the mirror before responding ok", () => {
  const src = readFileSync("src/frontend/app/api/onboarding/draft/route.ts", "utf8");
  const iIdle = src.indexOf("await mirrorIdle(8_000)");
  const iOk = src.indexOf("NextResponse.json({ ok: true })");
  assert.ok(iIdle !== -1, "draft route must await mirrorIdle(8_000)");
  assert.ok(iOk !== -1, "draft route must respond ok");
  assert.ok(iIdle < iOk, "draft route must await the mirror BEFORE responding ok");
});

test("onboarding complete route awaits the mirror before responding ok", () => {
  const src = readFileSync("src/frontend/app/api/onboarding/complete/route.ts", "utf8");
  const iIdle = src.indexOf("await mirrorIdle(8_000)");
  const iOk = src.indexOf("NextResponse.json({ ok: true })");
  assert.ok(iIdle !== -1, "complete route must await mirrorIdle(8_000)");
  assert.ok(iOk !== -1, "complete route must respond ok");
  assert.ok(iIdle < iOk, "complete route must await the mirror BEFORE responding ok");
});
