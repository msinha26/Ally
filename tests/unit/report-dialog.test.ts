/* PM 2026-12-16: "Report something to Ally" opens a POPUP, not another
   screen - with a text box and screenshot proof: max 2 screenshots, each
   max 5 MB.

   Run: node --test tests/unit/report-dialog.test.ts */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = join(import.meta.dirname, "..", "..", "src", "frontend");
const DIALOG = readFileSync(join(F, "components/ReportDialog.tsx"), "utf8");
const TRUST = readFileSync(join(F, "components/Trust.tsx"), "utf8");
const ACTIONS = readFileSync(join(F, "lib/actions.ts"), "utf8");
const RULES = readFileSync(join(F, "lib/rules.ts"), "utf8");

describe("the report is a popup, not a screen", () => {
  test("the safety menu renders ReportDialog, not a link to /me/reports", () => {
    assert.match(TRUST, /<ReportDialog subjectId=\{subjectId\} threadId=\{threadId\} label="Report" \/>/);
    assert.ok(!/reportHref/.test(TRUST), "the report link-out is gone");
    assert.match(DIALOG, /role="dialog"/);
    assert.match(DIALOG, /aria-modal="true"/);
    assert.match(DIALOG, /position: "fixed", inset: 0/);
  });

  test("the popup has the text box and the screenshot picker", () => {
    assert.match(DIALOG, /<textarea name="details"/);
    assert.match(DIALOG, /type="file"\s*\n?\s*name="screenshots"/);
    assert.match(DIALOG, /accept="image\/\*"/);
    assert.match(DIALOG, /multiple/);
    assert.match(DIALOG, /encType="multipart\/form-data"/);
    assert.match(DIALOG, /action=\{reportAction\}/);
  });

  test("the limits are one shared set: 2 screenshots, 5 MB each", () => {
    assert.match(RULES, /export const REPORT_MAX_SHOTS = 2;/);
    assert.match(RULES, /export const REPORT_MAX_SHOT_BYTES = 5 \* 1024 \* 1024;/);
    /* the client checks them on pick ... */
    assert.match(DIALOG, /files\.length > REPORT_MAX_SHOTS/);
    assert.match(DIALOG, /f\.size > REPORT_MAX_SHOT_BYTES/);
    /* ... and the server re-validates, never trusting the client */
    const block = ACTIONS.split(/export async function /).find((b) => b.startsWith("reportAction"))!;
    assert.match(block, /attachments\.length >= rules\.REPORT_MAX_SHOTS/);
    assert.match(block, /f\.size > rules\.REPORT_MAX_SHOT_BYTES/);
    assert.ok(block.includes('/^image\\//.test(f.type)'), "images only, re-checked server-side");
    assert.match(block, /store\.fileReport\(\{[\s\S]*attachments,/);
  });
});
