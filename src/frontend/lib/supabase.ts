/* The Supabase client (PostgREST over fetch — ZERO dependencies, so the
   repo's rule stands: tests run on plain node with type stripping, no
   npm install, ever).

   TWO-SOURCE PATTERN, the repo's standing one (the schematic map when the
   Maps key is absent; the deterministic profile text when the model key is
   absent): the in-memory store remains the demo's source of truth and stays
   fully functional; when SUPABASE_URL and SUPABASE_SERVICE_KEY are set,
   every write is ALSO mirrored to the database. When they are not set, the
   mirror is a silent no-op. Nothing in the app waits on the database — a
   write that cannot reach it logs and moves on, and the next write tries
   again.

   Server-only env (PRD 10.1): the service key never reaches the browser.
   The keys go in .env.local on the machine that runs the dev server:
     SUPABASE_URL=https://<project-ref>.supabase.co
     SUPABASE_SERVICE_KEY=<service-role key>
   The project must be in the Mumbai region (ap-south-1): the PRD requires
   all personal data stored in India (PRD 9.1, 9.5). */

const URL = process.env.SUPABASE_URL?.trim() || "";
const KEY = process.env.SUPABASE_SERVICE_KEY?.trim() || "";

/** True when the database mirror is on. */
export function supabaseOn(): boolean {
  return Boolean(URL && KEY);
}

async function request(
  method: "POST" | "PATCH" | "PUT",
  table: string,
  body: unknown,
  query: string
): Promise<void> {
  try {
    const res = await fetch(`${URL}/rest/v1/${table}${query}`, {
      method,
      headers: {
        "apikey": KEY,
        "Authorization": `Bearer ${KEY}`,
        "Content-Type": "application/json",
        "Prefer": method === "POST" ? "return=minimal" : "return=minimal",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      /* Never throw: the mirror must not break the app. The next write
         tries again. */
      console.error(`supabase ${table} ${method} ${res.status}`);
    }
  } catch (e) {
    console.error(`supabase ${table} ${method} failed`, e instanceof Error ? e.message : e);
  }
}

/** Insert rows; a duplicate key is logged, not thrown. */
export async function sbInsert(table: string, rows: Record<string, unknown>[]): Promise<void> {
  if (!supabaseOn() || rows.length === 0) return;
  await request("POST", table, rows, "");
}

/** Upsert rows on their natural key (on conflict do update). */
export async function sbUpsert(
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
): Promise<void> {
  if (!supabaseOn() || rows.length === 0) return;
  await request("POST", table, rows, `?on_conflict=${encodeURIComponent(onConflict)}`);
}
