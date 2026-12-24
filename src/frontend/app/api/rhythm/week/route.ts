/* GET /api/rhythm/week?weeksBack=N — one week of rhythm days, computed from
 *  THIS account's rhythm slots, which requireUser has just hydrated from
 *  Supabase (so the answer is database-backed even on a cold lambda).
 *
 *  PM 2026-12-24: the week arrows on the rhythm chart used to be Links, so
 *  every ← / → reloaded the whole page. The chart now calls this route and
 *  swaps only its own container. */

import { requireUser } from "@/lib/session";
import { rhythmDays } from "@/lib/store";

export async function GET(request: Request) {
  await requireUser();
  const raw = Number(new URL(request.url).searchParams.get("weeksBack"));
  const weeksBack = Number.isFinite(raw) ? Math.max(0, Math.min(520, Math.floor(raw))) : 0;
  return Response.json({ weeksBack, days: rhythmDays(weeksBack) });
}
