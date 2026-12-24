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
import { fetchPersistedCityAreas, persistCityAreas } from "@/lib/persist";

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

  /* PM report 2026-12-24: the area dropdown never appeared in PRODUCTION
     for a non-registry city (Bordumsa) while working in dev. The live
     chain (geocode + Overpass mirrors, each allowed 10s, then Google)
     can outlast Netlify's 10s function limit, so the lambda was killed
     mid-fetch and the client got no answer at all. The route now answers
     within a deadline, whatever is already known: on timeout or error it
     serves the cached/baseline list for the city (the in-flight fetch
     keeps running on a warm lambda and warms the cache for the client's
     retry), and it never returns a 500. */
  try {
    return await Promise.race([
      serve(city),
      /* PM 2026-12-24: 9 s, not 7 s - the live chain for a floorless city
         is geocode (3.5 s raced) + OSM/Google in parallel (6 s cap) =
         ~9 s worst, and Netlify hard-kills at 10 s. At 7 s a floorless city
         could NEVER succeed inside the deadline, so "No areas found for New
         Delhi yet" persisted until a warm lambda got lucky. The fallback
         below (persisted city_areas + snapshot + baseline) still answers
         at 9 s if the chain is slow. */
      new Promise<Response>((_, reject) =>
        setTimeout(() => reject(new Error("areas deadline")), 9_000)),
    ]);
  } catch (e) {
    console.error("[api/areas] answering with what is known:", e instanceof Error ? e.message : e);
    const known = cities.cityByName(city);
    const id = known?.id
      ?? (() => {
        const live = stateCities.liveCoordsFor(city) ?? stateCities.baselineCoordsFor(city);
        if (!live || live.lat == null || live.lng == null) return null;
        return cities.registerLiveCity({ name: live.name, state: live.state, lat: live.lat, lng: live.lng }).id;
      })();
    const snap = id ? areas.areasSnapshot(id) : [];
    const base = id
      ? areas.committedBaseline(id).filter((b) => !snap.some((s) => s.name === b.name))
      : [];
    /* PM 2026-12-24: the deadline fired, but an earlier lambda may have
       already fetched this city's areas and persisted them - serve those
       too, so a slow live chain never means an empty dropdown twice. */
    const knownAreas = [...snap, ...base].map((a) => ({
      id: "id" in a ? String(a.id) : `area-g-${a.name}`,
      name: a.name,
    }));
    const seen = new Set(knownAreas.map((a) => a.name));
    const persisted = (await fetchPersistedCityAreas(city)).filter((p) => !seen.has(p.name));
    return Response.json({ areas: [...knownAreas, ...persisted] });
  }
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
    /* The warm live cache first; when it is cold (or the city's state was
       never picked this session), the bundled LGD baseline by NAME -
       Along, Arunachal Pradesh is in it, so a small city resolves even
       before its state's cache was warmed (PM report 2026-12-15). */
    const live = stateCities.liveCoordsFor(city) ?? stateCities.baselineCoordsFor(city);
    if (!live) return Response.json({ areas: [] });
    /* PM 2026-12-24 ("No areas found for Margao yet" in production): a
       previous lambda may already have fetched this live city's areas -
       answer from Supabase instantly instead of re-running the geocode +
       Overpass chain, which on a cold lambda can outlast the 10 s
       function limit. */
    const persisted = await fetchPersistedCityAreas(city);
    if (persisted.length > 0) return Response.json({ areas: persisted });
    /* The bundled LGD list gives every city in the country by NAME, with
       no position - registerLiveCity needs one to build a bounding box.
       So the ONE city the person actually picked is geocoded here, once,
       rather than paying to geocode 5,021 up front. Google first, and
       when no key is set - or Google fails - Nominatim (OSM's keyless
       geocoder) answers instead, so a real city is still placed without
       any key; only a total failure leaves the list honestly empty. */
    let { lat, lng } = live;
    /* Whether the position came from the MAP or from the bundled
       baseline, which decides whether an empty answer is worth a second
       look below. */
    let fromGeocoder = false;
    if (lat === null || lng === null) {
      const at = await stateCities.geocodeCity(live.name, live.state);
      if (!at) return Response.json({ areas: [] });
      lat = at.lat;
      lng = at.lng;
      fromGeocoder = true;
    }
    const registered = cities.registerLiveCity({ name: live.name, state: live.state, lat, lng });
    const list = await areas.getAreas(registered.id);
    /* PM 2026-12-24: a successful live fetch is written to Supabase so
       every later cold lambda serves it instantly (fire-and-forget: the
       answer goes out now, the write must never delay or fail it). */
    if (list.length > 0) {
      void persistCityAreas(
        city,
        list.map((a) => ({ name: a.name, lat: a.centroid.lat, lng: a.centroid.lng })),
      );
    }
    if (list.length > 0 || fromGeocoder) return json(list);

    /* NO AREAS, and the position came from the BUNDLED BASELINE rather
       than from the map. That is the symptom of a bad datum, and there
       was one: the baseline puts Peren, Nagaland at 25.55, 93.08 -
       sixty-six kilometres from the town at 25.538, 93.733 - so the
       search ran on a box around the wrong place and found nothing. The
       city was never geocoded to check, precisely BECAUSE the baseline
       already had a coordinate (PM 2026-12-14: "fix why no areas could
       be found").

       So ask the map where this city actually is, once, and only when
       the cheap answer came back empty. A geocode per city is what the
       baseline exists to avoid; paying for one when the baseline has
       plainly failed is not the same thing. */
    const at = await stateCities.geocodeCity(live.name, live.state);
    if (!at || (at.lat === lat && at.lng === lng)) return json(list);
    cities.relocateLiveCity({ name: live.name, state: live.state, lat: at.lat, lng: at.lng });
    /* The cached list was found around the OLD place, empty or not. */
    areas.forgetCityAreas(registered.id);
    const relocated = await areas.getAreas(registered.id);
    if (relocated.length > 0) {
      void persistCityAreas(
        city,
        relocated.map((a) => ({ name: a.name, lat: a.centroid.lat, lng: a.centroid.lng })),
      );
    }
    return json(relocated);
  }
}

function json(list: Array<{ id: string; name: string }>) {
  return Response.json({ areas: list.map((a) => ({ id: a.id, name: a.name })) });
}

/** One city's areas, by id. Nothing here reads the process-wide active
 *  city, so a concurrent request cannot change the answer. */
async function serveFor(cityId: string) {
  const list = await areas.getAreas(cityId);
  return Response.json({ areas: list.map((a) => ({ id: a.id, name: a.name })) });
}
