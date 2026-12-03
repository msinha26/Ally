/* GET /api/areas?city=<name> — the ACTIVE city's runtime areas, live
   from the area source (OSM first, Google second). PM rule 2026-12-03
   ("I am entering real customer data. There is no test data."): the
   onboarding area options come from HERE, not from a hard-coded list.
   The old static list was Bengaluru's shown in every city. If the city
   is unknown or missing the route falls back to the process's active
   city, and a failed fetch is an honest empty list (the client shows a
   loading/empty state, and the person can still type an answer). */

import * as areas from "@/lib/areas";
import * as cities from "@/lib/cities";

export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city") ?? "";
  if (city) {
    const c = cities.cityByName(city);
    if (c) areas.setActiveCity(c.id);
  }
  await areas.getAreas();
  return Response.json({
    areas: areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name })),
  });
}
