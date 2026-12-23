/* The Supabase mirror's env wiring: both naming conventions resolve, and
 * the mirror's on/off state follows them. The silent-name-mismatch defect
 * of 2026-12-03 (example named one pair, code read another, the mirror
 * never turned on and no row ever landed) is pinned here.
 *
 * Run: node --test tests/unit/supabase-env.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { mirrorUuid, preferHeader, resolveSupabaseEnv } from "../../src/frontend/lib/supabase.ts";
import { feedbackReasonForDb, lanternEventRow, requestRow } from "../../src/frontend/lib/persist.ts";

const URL_ = "https://demo.supabase.co";
const KEY_ = "service-role-key";

describe("the Supabase mirror env wiring", () => {
  test("the frontend demo's own names turn it on", () => {
    const r = resolveSupabaseEnv({ SUPABASE_URL: URL_, SUPABASE_SERVICE_KEY: KEY_ });
    assert.deepEqual(r, { url: URL_, key: KEY_, on: true });
  });

  test(".env.example's names turn it on too - the mismatch never silences the mirror again", () => {
    const r = resolveSupabaseEnv({ NEXT_PUBLIC_SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY_ });
    assert.equal(r.on, true);
    assert.equal(r.url, URL_);
    assert.equal(r.key, KEY_);
  });

  test("whichever pair is present wins; a mix is fine", () => {
    assert.equal(resolveSupabaseEnv({ SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY_ }).on, true);
    assert.equal(resolveSupabaseEnv({ NEXT_PUBLIC_SUPABASE_URL: URL_, SUPABASE_SERVICE_KEY: KEY_ }).on, true);
  });

  test("either half missing means off", () => {
    assert.equal(resolveSupabaseEnv({ SUPABASE_URL: URL_ }).on, false);
    assert.equal(resolveSupabaseEnv({ SUPABASE_SERVICE_KEY: KEY_ }).on, false);
    assert.equal(resolveSupabaseEnv({}).on, false);
  });

  test("the ANON key is not a service key: it alone must not turn the mirror on", () => {
    const r = resolveSupabaseEnv({
      NEXT_PUBLIC_SUPABASE_URL: URL_,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    });
    assert.equal(r.on, false, "anon alone is refused by RLS; the mirror must not pretend to be on");
  });

  test("surrounding whitespace is trimmed, so a pasted key works", () => {
    const r = resolveSupabaseEnv({ SUPABASE_URL: `  ${URL_}  `, SUPABASE_SERVICE_KEY: `  ${KEY_} ` });
    assert.equal(r.on, true);
    assert.equal(r.url, URL_);
  });
});

/* PM report 2026-12-03 ("No data in supabase still"): an upsert is
   on_conflict in the query AND merge-duplicates in Prefer. PostgREST
   answers 400 to the one without the other, so both halves are pinned. */
describe("the upsert contract with PostgREST", () => {
  test("an upsert announces merge-duplicates, a plain insert does not", () => {
    assert.match(preferHeader(true), /resolution=merge-duplicates/);
    assert.match(preferHeader(false), /^return=minimal$/);
  });
});

/* PM report 2026-12-03: the demo ids ("u-priya") are not uuids and the
   schema types every id column as uuid, so every write 400'd. The mirror
   converts each demo id to a DETERMINISTIC uuid: same id in, same uuid
   out, forever - so upserts join - and two ids never collide. */
describe("the demo id to database uuid conversion", () => {
  test("a valid uuid, stable across calls, distinct across ids", () => {
    const u = mirrorUuid("u-priya");
    assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(u, mirrorUuid("u-priya"), "the same demo id maps to the same uuid forever");
    assert.notEqual(u, mirrorUuid("u-priya2"), "two demo ids never collide");
    assert.match(mirrorUuid("r-essentials-1"), /^[0-9a-f-]{36}$/);
  });
});

/* PM report 2026-12-03 ("All the credentials are correct. Why is data not
 * getting saved"): the lantern ledger's thread id went to the database RAW
 * ("t-12"), while persistThread writes mirrorUuid(thread.id) - so every
 * lantern award failed the uuid syntax or the foreign key and the ledger
 * stayed empty while threads and messages mirrored fine. The row builder
 * mirrors EVERY id, so the award joins its thread. */
describe("the lantern ledger row", () => {
  test("the thread id is mirrored, so the award joins its thread", () => {
    const row = lanternEventRow("u-meha", 2, "meaningful_reply", "t-12");
    assert.equal(row.thread_id, mirrorUuid("t-12"));
    assert.match(String(row.thread_id), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(row.user_id, mirrorUuid("u-meha"));
    assert.equal(row.delta, 2);
    assert.equal(row.reason, "meaningful_reply");
  });

  test("a system award with no thread writes null, never a raw id", () => {
    const row = lanternEventRow("u-meha", -3, "conduct_reset", null);
    assert.equal(row.thread_id, null);
  });
});

/* PM question 2026-12-03 ("are the columns in the table matching what is
 * asked?"): the request row the mirror writes must carry the REAL question,
 * kind, area and status - the old stub hardcoded kind "places" and an empty
 * question, so a housing request landed as a blank places row. */
describe("the requests row the mirror writes", () => {
  const req = {
    id: "r-housing-1", userId: "u-meha", kind: "housing",
    questionText: "A 1BHK near HSR under 30k?", areaId: "area-osm-42", status: "routing",
  };

  test("keeps the real question, kind, area and status, ids mirrored", () => {
    const row = requestRow(req);
    assert.equal(row.kind, "housing");
    assert.equal(row.question_text, "A 1BHK near HSR under 30k?");
    assert.equal(row.area_id, "area-osm-42");
    assert.equal(row.status, "routing");
    assert.equal(row.id, mirrorUuid("r-housing-1"));
    assert.equal(row.user_id, mirrorUuid("u-meha"));
    assert.ok(row.updated_at);
  });

  test("a null area stays null - the column is nullable, not faked", () => {
    const row = requestRow({ ...req, areaId: null });
    assert.equal(row.area_id, null);
  });
});

/* The pick_feedback reason maps onto the schema's enum, and NO reason (a
 * like, a save) is null - the old expression turned every like's null
 * reason into a fake "other". */
describe("the feedback reason mapping", () => {
  test("a like's null reason stays null, never a fake other", () => {
    assert.equal(feedbackReasonForDb("like", null), null);
    assert.equal(feedbackReasonForDb("like", ""), null);
    assert.equal(feedbackReasonForDb("save", null), null);
  });

  test("a known reason passes through, an unknown one becomes other", () => {
    assert.equal(feedbackReasonForDb("not_for_me", "too_loud"), "too_loud");
    assert.equal(feedbackReasonForDb("not_for_me", "too_costly"), "too_costly");
    assert.equal(feedbackReasonForDb("not_for_me", "did not like it"), "other");
  });

  /* The schema requires one of a not_for_me row, and the curation card's
     thumbs-down is a single press with no reason to give (2026-12-20). */
  test("a dislike with no reason still satisfies the CHECK", () => {
    assert.equal(feedbackReasonForDb("not_for_me", null), "other");
  });
});
