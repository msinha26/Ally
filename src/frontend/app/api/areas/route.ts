/* GET /api/areas?city=<name> — the SELECTED city's runtime areas, live
   from the area source (OSM first, Google second). PM rule 2026-12-03
   ("I am entering real customer data. There is no test data."): the
   onboarding area options come from HERE, not from a hard-coded list.

   PM rule 2026-12-04, verbatim: "PLS ASK destination state and city and
   only show areas on the selected destination city. DO NOT ASSUME
   DESTINATION CITY TO BE BENGALURU" (screenshot "Screenshot 2026-12-04
   at 5.57.03 PM": the areas screen offered "Select an area in
   Bengaluru" for a city that was not Bengaluru). The old route fell back
   to the process's ACTIVE city whenever the requested name was unknown
   or missing - and on a cold start the active city IS Bengaluru, so a
   city the registry never held silently got Bengaluru's areas. That
   fallback is gone:

   - no city asked for -> no areas, never the active city's;
   - a registry or live city -> its own areas;
   - a city only the state's warm cache knows (a baseline or live pick,
     registered at onboarding confirm) -> it is registered HERE from its
     own position and its areas are served;
   - a name nothing knows -> an honest empty list, and the client shows
     its typed fallback. No assumption, ever. */

import { requireUser } from "@/lib/session";
import * as areas from "@/lib/areas";
import * as cities from "@/lib/cities";
import * as stateCities from "@/lib/stateCities";

export async function GET(request: Request) {
  /* Signed in first. PM 2026-12-08, found in an end-to-end sweep: this
     route answered with NO SESSION COOKIE, and it spends money on every
     call - Overpass, then Google Places. An endpoint that
     anyone who can reach the host may call in a loop is a quota drain
     and, for a route that reads free text, an open model proxy.

     Every caller is already behind a session: this is reached from
     onboarding and the review screen, both of which require one, so
     nothing legitimate is turned away. */
  await requireUser();
  const city = new URL(request.url).searchParams.get("city") ?? "";
  if (!city.trim()) return Response.json({ areas: [] });

  /* This route no longer TOUCHES the process-wide registry at all.
     It used to switch it to the city asked about and restore it in a
     finally - the fix for PM 2026-12-07 ("Barapeta" appeared in a
     dropdown for someone nowhere near Assam). Borrowing was still
     mutation: the restore fired while OTHER requests were mid-await, so
     it became a cause of the same class of defect it was meant to stop
     (PM 2026-12-14, Uri served Bengaluru's areas). Nothing is borrowed
     because nothing is shared: the city is passed down as an argument. */
  return serve(city);
}

async function serve(city: string) {

  /* THE CITY IS NAMED, NOT ASSUMED. PM report 2026-12-14: "AREAS OF
     BANGALORE ARE DISPLAYED FOR URI."

     This used to set the process-wide active city, await the network,
     and then read areasSnapshot() - the process-wide list. Between the
     await and the read, any other request could move that global: this
     route's own finally, restoring a borrowed city, is enough. The
     reader then got whatever city the process had drifted to, which on
     a cold start was Bengaluru, so Uri was served Bengaluru's 298
     areas. Reproduced in tests/unit/areas-city-race.test.ts.

     getAreas(id) now takes the city as an argument and returns that
     city's list, so the answer cannot be anything but the city asked
     for, whatever else the process is doing. */
  const known = cities.cityByName(city);
  if (known) {
    return serveFor(known.id);
  } else {
    /* A baseline or live city picked from the state's dropdown: the
       onboarding flow already warmed the state's cache (GET /api/cities
       when the state was picked), so the city's own position is here.
       Registering it now - exactly the way the onboarding confirm will -
       keeps the areas off Bengaluru without waiting for the confirm. */
    const live = stateCities.liveCoordsFor(city);
    if (!live) return Response.json({ areas: [] });
    /* The bundled LGD list gives every city in the country by NAME, with
       no position - registerLiveCity needs one to build a bounding box.
       So the ONE city the person actually picked is geocoded here, once,
       rather than paying to geocode 5,021 up front. Without a key, or on
       a failure, the city does not register and the areas list is
       honestly empty, exactly as before. */
    let { lat, lng } = live;
    if (lat === null || lng === null) {
      const at = await stateCities.geocodeCity(live.name, live.state);
      if (!at) return Response.json({ areas: [] });
      lat = at.lat;
      lng = at.lng;
    }
    return serveFor(
      cities.registerLiveCity({ name: live.name, state: live.state, lat, lng }).id,
    );
  }
}

/** One city's areas, by id. Nothing here reads the process-wide active
 *  city, so a concurrent request cannot change the answer. */
async function serveFor(cityId: string) {
  const list = await areas.getAreas(cityId);
  return Response.json({ areas: list.map((a) => ({ id: a.id, name: a.name })) });
}
