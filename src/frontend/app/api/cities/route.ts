/* GET /api/cities?state=<name> — ALL the state's cities, live.

   PM rule 2026-12-04 ("When a state is selected, all the cities in the
   state must be displayed"): the old dropdown showed only the registry's
   cities for the state, so West Bengal offered exactly Kolkata. The list
   here is the live source's answer (OSM first, Google second — the same
   chain and degradation rules as /api/areas), with the registry's checked
   names merged in first. A failed fetch is an honest short list (the
   registry's), never a mystery, and the next render retries after a
   minute. The route also warms the server-side cache that carries each
   city's real position, so the onboarding confirm can register a live
   city the registry never held. */

import * as stateCities from "@/lib/stateCities";

export async function GET(request: Request) {
  const state = new URL(request.url).searchParams.get("state") ?? "";
  if (!state.trim()) return Response.json({ cities: [] });
  const live = await stateCities.getStateCities(state);
  return Response.json({ cities: stateCities.mergeStateCities(state, live) });
}
