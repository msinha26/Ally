/* The Supabase client (PostgREST over fetch - ZERO dependencies, so the
   repo's rule stands: tests run on plain node with type stripping, no
   npm install, ever).

   TWO-SOURCE PATTERN, the repo's standing one (the schematic map when the
   Maps key is absent; the deterministic profile text when the model key is
   absent): the in-memory store remains the demo's source of truth and stays
   fully functional; when SUPABASE_URL and SUPABASE_SERVICE_KEY are set,
   every write is ALSO mirrored to the database. When they are not set, the
   mirror is a silent no-op. Nothing in the app waits on the database - a
   write that cannot reach it logs and moves on, and the next write tries
   again.

   Server-only env (PRD 10.1): the service key never reaches the browser.
   The keys go in .env.local on the machine that runs the dev server:
     SUPABASE_URL=https://<project-ref>.supabase.co
     SUPABASE_SERVICE_KEY=<service-role key>
   The project must be in the Mumbai region (ap-south-1): the PRD requires
   all personal data stored in India (PRD 9.1, 9.5). */

/* Both naming conventions resolve, so a correctly-filled .env.local from
   either the frontend demo's comment or the repo's .env.example turns the
   mirror on. The silent mismatch was the live defect of 2026-12-03: the
   example named NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, the
   code read SUPABASE_URL + SUPABASE_SERVICE_KEY, and the mirror quietly
   never turned on - no error, no rows, and a PM staring at empty tables. */
export function resolveSupabaseEnv(
  env: Record<string, string | undefined> = process.env,
): { url: string; key: string; on: boolean } {
  const url = (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (env.SUPABASE_SERVICE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return { url, key, on: Boolean(url && key) };
}

const resolved = resolveSupabaseEnv();
const URL = resolved.url;
const KEY = resolved.key;

/* Say it once, where the dev server log is already being read - a mirror
   that is off with no message is indistinguishable from a broken one. The
   plain `node --test` runs skip the log: tests never configure Supabase. */
if (process.env.NEXT_RUNTIME || process.env.NODE_ENV === "development" || process.env.NODE_ENV === "production") {
  if (resolved.on) {
    console.log(`supabase mirror: ON (${URL})`);
  } else {
    console.warn(
      "supabase mirror: OFF - set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env.local " +
      "(Settings > API: the project URL and the service_role key; the anon key is refused by RLS). " +
      "Every app write stays in memory; nothing reaches the database until they are set.",
    );
  }
}

/** True when the database mirror is on. */
export function supabaseOn(): boolean {
  return resolved.on;
}

/* PM report 2026-12-03 ("All the credentials are correct. Why is data
   not getting saved"): they were - and every write still 400'd. The demo's
   ids are short strings ("u-priya", "r-essentials-1", "t-1"); the schema
   types every id column as UUID, and PostgREST refuses a non-uuid string
   with "invalid input syntax for type uuid". The mirror therefore
   converts every demo id to a DETERMINISTIC UUID: the same demo id maps
   to the same database uuid forever, so upserts join (a person's answers,
   profile, threads and lanterns all hang off one stable row), and two
   demo ids never collide. This is a mirror-side detail only - the app
   keeps its own ids untouched. */
import { createHash } from "node:crypto";

export function mirrorUuid(demoId: string): string {
  const h = createHash("sha256").update(`ally:${demoId}`).digest("hex");
  return [
    h.slice(0, 8), h.slice(8, 12), h.slice(12, 16),
    h.slice(16, 20), h.slice(20, 32),
  ].join("-");
}

/* The Prefer header, per call. PM report 2026-12-03 ("No data in supabase
   still"): every upsert is a POST with ?on_conflict=..., and PostgREST
   answers 400 "on_conflict ... is only allowed when Prefer:
   resolution=merge-duplicates is specified" without this header. The
   missing preference made EVERY upsert fail - the very first user row
   included - so the tables stayed empty whatever the schema said. */
export function preferHeader(upsert: boolean): string {
  return upsert ? "resolution=merge-duplicates,return=minimal" : "return=minimal";
}

async function request(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  table: string,
  body: unknown,
  query: string,
  upsert = false
): Promise<void> {
  try {
    const res = await fetch(`${URL}/rest/v1/${table}${query}`, {
      method,
      headers: {
        "apikey": KEY,
        "Authorization": `Bearer ${KEY}`,
        "Content-Type": "application/json",
        "Prefer": preferHeader(upsert),
      },
      ...(method === "DELETE" ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      /* Never throw: the mirror must not break the app. The next write
         tries again. But say WHY: PostgREST's 400/401 body names the
         column, the preference or the key, and "POST 400" alone is how
         this stayed undiagnosed for a day. */
      const why = await res.text().catch(() => "");
      console.error(`supabase ${table} ${method} ${res.status}: ${why.slice(0, 200)}`);
    }
  } catch (e) {
    console.error(`supabase ${table} ${method} failed`, e instanceof Error ? e.message : e);
  }
}

/** Insert rows; a duplicate key is logged, not thrown. */
/**
 * Merge columns INTO a row that already exists. A PATCH, not an upsert.
 *
 * An upsert cannot do this job. PostgREST sends an upsert as
 * `INSERT ... ON CONFLICT DO UPDATE`, and PostgreSQL validates NOT NULL on
 * the proposed insert tuple BEFORE it resolves the conflict - so an upsert
 * carrying only some columns fails with 23502 even when the row is already
 * there. Found the moment the new answer columns went live: both
 * `users` (email, display_name, member_kind are NOT NULL) and `profiles`
 * (summary_private is NOT NULL) 400'd on every write.
 *
 * The caller is responsible for the row existing; persist.mirror's ordering
 * is what guarantees it.
 */
export async function sbUpdate(
  table: string,
  filter: string,
  row: Record<string, unknown>,
): Promise<void> {
  if (!supabaseOn()) return;
  await request("PATCH", table, row, `?${filter}`);
}

export async function sbInsert(table: string, rows: Record<string, unknown>[]): Promise<void> {
  if (!supabaseOn() || rows.length === 0) return;
  await request("POST", table, rows, "");
}

/** Delete rows matching a filter (PostgREST query string, e.g.
 *  "user_id=eq.<uuid>&pick_id=eq.<uuid>"). Used by the bookmark's
 *  un-save: saved_picks rows persist until the person removes them. */
export async function sbDelete(table: string, filter: string): Promise<void> {
  if (!supabaseOn()) return;
  await request("DELETE", table, null, `?${filter}`);
}

/** Like sbDelete, but a failure THROWS. For the bookmark state rows that a
 *  cold lambda must read back reliably (PM 2026-12-24: a bookmarked
 *  curation missing from the bookmark screen). */
export async function sbDeleteStrict(table: string, filter: string): Promise<void> {
  if (!supabaseOn()) return;
  const res = await fetch(`${URL}/rest/v1/${table}?${filter}`, {
    method: "DELETE",
    headers: {
      "apikey": KEY,
      "Authorization": `Bearer ${KEY}`,
      "Prefer": "return=minimal",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const why = await res.text().catch(() => "");
    throw new Error(`supabase ${table} DELETE ${res.status}: ${why.slice(0, 200)}`);
  }
}

/** Read rows (GET). The mirror has always been write-only; the bookmarks
 *  screen is the first reader (PM 2026-12-17: the bookmark screen fetches
 *  the bookmarked items FROM the database). Same contract as the writes:
 *  when the mirror is off, or the call fails, the answer is an empty list
 *  and the caller falls back to the in-memory store - a read must never
 *  break the page. */
export async function sbSelect(
  table: string,
  query: string,
): Promise<Record<string, unknown>[]> {
  if (!resolved.on) return [];
  return sbSelectStrict(table, query).catch((e) => {
    console.error(`supabase ${table} GET failed`, e instanceof Error ? e.message : e);
    return [];
  });
}

/** Like sbSelect, but a transport/HTTP failure THROWS instead of answering
 *  []. For the reads that gate navigation (the onboarding-completion marker):
 *  an empty list means "no row", an error means "could not ask" - and those
 *  two must not be confused, or a transient Supabase failure becomes a
 *  redirect (PM 2026-12-24: a signed-in user was bounced to /onboarding when
 *  the marker read failed on a cold lambda). */
export async function sbSelectStrict(
  table: string,
  query: string,
): Promise<Record<string, unknown>[]> {
  if (!resolved.on) return [];
  const res = await fetch(`${URL}/rest/v1/${table}?${query}`, {
    method: "GET",
    headers: {
      "apikey": KEY,
      "Authorization": `Bearer ${KEY}`,
      "Accept": "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const why = await res.text().catch(() => "");
    throw new Error(`supabase ${table} GET ${res.status}: ${why.slice(0, 200)}`);
  }
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/** Like sbUpsert, but a failure THROWS. For the writes that gate navigation
 *  (the onboarding-completion marker): the mirror logs and swallows errors,
 *  so a queued write can die silently and a cold lambda then reads "no row"
 *  - which is exactly how a finished onboarding got restarted (PM
 *  2026-12-24, bookmark tab bounced to /onboarding). */
export async function sbUpsertStrict(
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
): Promise<void> {
  if (!supabaseOn() || rows.length === 0) return;
  const res = await fetch(`${URL}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: "POST",
    headers: {
      "apikey": KEY,
      "Authorization": `Bearer ${KEY}`,
      "Content-Type": "application/json",
      "Prefer": preferHeader(true),
    },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const why = await res.text().catch(() => "");
    throw new Error(`supabase ${table} UPSERT ${res.status}: ${why.slice(0, 200)}`);
  }
}

/** Upsert rows on their natural key (on conflict do update). */
export async function sbUpsert(
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
): Promise<void> {
  if (!supabaseOn() || rows.length === 0) return;
  /* The upsert contract: on_conflict in the query, merge-duplicates in
     the Prefer header. Either alone is a 400. */
  await request("POST", table, rows, `?on_conflict=${encodeURIComponent(onConflict)}`, true);
}
