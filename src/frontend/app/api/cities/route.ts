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

import { requireUser } from "@/lib/session";
import * as stateCities from "@/lib/stateCities";

export async function GET(request: Request) {
  /* Signed in first. PM 2026-12-08, found in an end-to-end sweep: this
     route answered with NO SESSION COOKIE, and it spends money on every
     call - a live city lookup, and Google geocoding behind it. An endpoint that
     anyone who can reach the host may call in a loop is a quota drain
     and, for a route that reads free text, an open model proxy.

     Every caller is already behind a session: this is reached from
     onboarding and the review screen, both of which require one, so
     nothing legitimate is turned away. */
  await requireUser();
  const state = new URL(request.url).searchParams.get("state") ?? "";
  if (!state.trim()) return Response.json({ cities: [] });
  /* PM report 2026-12-24: the dropdown degraded to the registry's one city
     in PRODUCTION while working in dev - the route never returned a list
     there (cold-lambda hiccup: session read or live-source chain). A route
     whose job is "the state's cities" must never answer empty when the
     bundled LGD baseline ships the whole list: on ANY error, serve the
     baseline merged the same way a good answer is. */
  try {
    const live = await stateCities.getStateCities(state);
    return Response.json({ cities: stateCities.mergeStateCities(state, live) });
  } catch (e) {
    console.error("[api/cities] falling back to the bundled baseline:", e instanceof Error ? e.message : e);
    const base = stateCities.baselineStateCities(state);
    return Response.json({ cities: stateCities.mergeStateCities(state, base) });
  }
}
