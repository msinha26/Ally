/* PM 2026-12-24: three persistence/UX rules, pinned.
 *
 * 1. The profile and BOTH summaries are persisted AND hydrated: the write
 *    side is persistProfile / persistPublicSummary, the read side is
 *    fetchProfile / fetchPublicSummary called from store.hydrateUserContent,
 *    so a cold lambda hands the confirmed profile back on sign-in.
 * 2. KYC details uploaded by the user are persisted to a kyc_uploads row
 *    (state, doc type/size, name on ID, age band) - never the exact date of
 *    birth, and never the document bytes - mirrored on submit AND on the
 *    moderator's verify/reject decision, and flushed before the lambda can
 *    freeze.
 * 3. Clicking "Why KYC?" on Settings opens a POPUP (role=dialog) explaining
 *    why KYC is required - not a link to another screen.
 *
 * Run: node --test tests/unit/kyc-persist.test.ts
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const F = (...parts: string[]) =>
  readFileSync(join(import.meta.dirname, "..", "..", ...parts), "utf8");

const PERSIST = F("src", "frontend", "lib", "persist.ts");
const STORE = F("src", "frontend", "lib", "store.ts");
const ACTIONS = F("src", "frontend", "lib", "actions.ts");
const SCHEMA = F("supabase", "schema.sql");
const SETTINGS = F("src", "frontend", "app", "(app)", "settings", "page.tsx");
const POPUP = F("src", "frontend", "components", "WhyKycPopup.tsx");

describe("the profile and both summaries are persisted and hydrated", () => {
  test("persist carries the profile write and the profile/public-summary reads", () => {
    assert.match(PERSIST, /export async function persistProfile\(/);
    assert.match(PERSIST, /export async function persistPublicSummary\(/);
    assert.match(PERSIST, /export async function fetchProfile\(userId: string\)/);
    assert.match(PERSIST, /export async function fetchPublicSummary\(userId: string\)/);
  });

  test("hydrateUserContent pulls profile, public summary and KYC back per-account", () => {
    const hydrate = STORE.slice(
      STORE.indexOf("export async function hydrateUserContent"),
      STORE.indexOf("export function saveOnboardingDraft"),
    );
    assert.match(hydrate, /persist\.fetchProfile\(userId\)/);
    assert.match(hydrate, /persist\.fetchPublicSummary\(userId\)/);
    assert.match(hydrate, /persist\.fetchKycUpload\(userId\)/);
    assert.match(hydrate, /p\.summaryPrivate = profileRow\.summaryPrivate/);
    assert.match(hydrate, /me\.publicSummary\.summary = publicSummary\.summary/);
  });
});

describe("KYC uploads are persisted, without dob or bytes", () => {
  test("the schema has a kyc_uploads table keyed by user", () => {
    const block = SCHEMA.slice(SCHEMA.indexOf("create table if not exists kyc_uploads"));
    assert.match(block, /user_id uuid primary key references users\(id\)/);
    assert.match(block, /state text not null/);
    assert.match(block, /doc_type text/);
    assert.match(block, /doc_size_bytes integer/);
    assert.match(block, /name_on_id text/);
    assert.match(block, /age_band text/);
    assert.ok(!/date_of_birth|dob/.test(block), "the exact date of birth is never a kyc_uploads column");
  });

  test("persist writes and reads the KYC record", () => {
    assert.match(PERSIST, /export async function persistKycUpload\(userId: string/);
    assert.match(PERSIST, /export async function fetchKycUpload\(userId: string\)/);
    assert.match(PERSIST, /sbUpsert\("kyc_uploads"/);
    assert.match(PERSIST, /sbSelect\(\s*"kyc_uploads"/);
  });

  test("submit mirrors the KYC record; the moderator decision mirrors it too", () => {
    const submit = STORE.slice(
      STORE.indexOf("export function submitVerification"),
      STORE.indexOf("export { seed }"),
    );
    assert.match(submit, /persist\.mirror\(\(\) => persist\.persistKycUpload\(me\.id/);
    assert.match(submit, /ageBand: idRead \? rules\.ageBandFromDob\(idRead\.dob\) : null/);
    assert.ok(!/dob:/.test(submit.match(/persist\.persistKycUpload\(me\.id, \{[\s\S]*?\}\)\)/)![0]),
      "the raw dob never reaches the persisted record");
    const decide = STORE.slice(STORE.indexOf('if (c.kind === "id_check")'));
    assert.match(decide, /state: "verified"/);
    assert.match(decide, /state: "unverified"/);
  });

  test("the upload action flushes the mirror before the lambda can freeze", () => {
    const upload = ACTIONS.slice(
      ACTIONS.indexOf("export async function uploadIdAction"),
      ACTIONS.indexOf("export async function saveProfileDetailsAction"),
    );
    assert.match(upload, /await persist\.mirrorIdle\(\);\s*\n\s*redirect\("\/verify\?uploaded=1"\)/);
  });

  test("hydration restores the KYC state on a cold lambda", () => {
    const hydrate = STORE.slice(
      STORE.indexOf("export async function hydrateUserContent"),
      STORE.indexOf("export function saveOnboardingDraft"),
    );
    assert.match(hydrate, /me\.verificationState = kyc\.state as never/);
  });
});

describe("'Why KYC?' opens a popup that says why KYC is required", () => {
  test("the popup is a dialog with the explanation", () => {
    assert.match(POPUP, /role="dialog"/);
    assert.match(POPUP, /aria-modal="true"/);
    assert.match(POPUP, /Why Ally requires KYC/, "the single heading (PM 2026-12-24: the duplicate 'Why Ally asks for your ID' heading is removed)");
    assert.ok(!/Why Ally asks for your ID/.test(POPUP));
    assert.match(POPUP, /Why KYC[?]/);
    assert.match(POPUP, /government photo ID/);
    assert.match(POPUP, /You have 14 days/);
    assert.match(POPUP, /end of day 14, your account will be removed/);
    assert.match(POPUP, /Aadhaar card · Passport · Driving licence · Voter ID · PAN card/);
    assert.match(POPUP, /encrypted and stored on servers in India/);
    assert.match(POPUP, /erased within 30 days/);
  });

  test("the Settings KYC card renders the popup instead of a link", () => {
    assert.match(SETTINGS, /import \{ WhyKycPopup \} from "@\/components\/WhyKycPopup"/);
    assert.match(SETTINGS, /<WhyKycPopup \/>/);
    assert.ok(!/href="\/verify#why"/.test(SETTINGS));
  });
});
