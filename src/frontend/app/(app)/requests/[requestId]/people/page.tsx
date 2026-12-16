/* S10 — Locals map (Journeys 3, 4, 9)

   The map is never a tab. It only ever shows the people notified for ONE
   request, which is why this route always carries a request id: Ally has no
   directory of people nearby, because there are no public profiles (PRD 4.6).

   Pins sit at neighbourhood centroids and nowhere else. Several people in one
   area share an identical pin, which is the intended behaviour. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  askingFromView, currentUser, myThreads, nearbyLocals, notifiedFor, publicPerson, requestById,
  seed, userById,
} from "@/lib/store";
import { PEOPLE_RADIUS_KM } from "@/lib/rules";
import * as areasModule from "@/lib/areas";
import { cityById } from "@/lib/cities";
import { backFromPeopleMap } from "@/lib/map";
import { emailNotifiedLocals } from "@/lib/mail";
import { PeopleBoard } from "./PeopleBoard";
import { RadiusFinder } from "./RadiusFinder";
import { LocationPicker } from "./LocationPicker";

export default async function PeoplePage({
  params,
  searchParams,
}: {
  params: Promise<{ requestId: string }>;
  searchParams: Promise<{ location?: string; from?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  /* Any city (2026-12-03): the notice names the person's own city. */
  const cityName = seed.cities.find((c) => c.id === currentUser().cityId)?.name ?? "your city";
  /* PM rule 2026-12-03 ("no test data"): no seeded centroid fallback.
     When an area cannot be resolved the map centres on the ACTING
     city's own bounding box, from the registry - real geometry,
     never a demo pin and never a hard-coded coordinate. */
  const actingCity = cityById(currentUser().cityId ?? "");
  const cityCentre = actingCity
    ? {
        lat: (actingCity.bbox.south + actingCity.bbox.north) / 2,
        lng: (actingCity.bbox.west + actingCity.bbox.east) / 2,
      }
    : { lat: 0, lng: 0 };
  await areasModule.getAreas();

  const { requestId } = await params;
  const { location, from: cameFrom } = await searchParams;
  const backHref = backFromPeopleMap(cameFrom, requestId);
  const req = requestById(requestId);
  if (!req) notFound();

  const area = areasModule.areaById(req.areaId ?? "");
  const areaName = area?.name ?? "your area";

  /* Run the matcher so the page shows live rule output rather than a snapshot.
     Every rejection it records stays in the store, asserted by the behaviour
     tests; none of it reaches the person (2026-12-02 review). */
  const notified = notifiedFor(req.id);
  /* Every local notified for this question (company create-chat, ask-locals
     from a pick, housing ask-local) gets an email with Ally's AI summary of
     the question and a link to reply — once per local per question. */
  emailNotifiedLocals(req.id);

  /* The person may start chats with MORE THAN ONE helper for this question.
     Each thread they have opened on this request is passed to the board, so
     the map can mark who has been reached and the pane can offer the open
     conversations rather than pretending each contact is the first. */
  const chatByHelper = new Map<string, { threadId: string; status: string; frozen: boolean }>();
  for (const t of myThreads()) {
    if (t.thread.requestId !== req.id) continue;
    chatByHelper.set(t.person.id, { threadId: t.thread.id, status: t.status, frozen: t.frozen });
  }

  const people = notified
    .sort((a, b) => a.rank - b.rank)
    .map((n) => {
      const u = userById(n.helperId)!;
      const pa = areasModule.areaById(u.homeAreaId ?? "")!;
      return {
        person: publicPerson(n.helperId)!,
        areaName: pa.name,
        plot: pa.plot,
        /* The AREA's centroid. The page never holds this person's own
           position, so the map cannot leak one (PRD 8.3). */
        areaCentroid: { lat: pa.centroid.lat, lng: pa.centroid.lng },
        replied: n.repliedAt !== null,
        matchReason: n.matchReason as Record<string, unknown>,
        chat: chatByHelper.get(n.helperId) ?? null,
      };
    });

  const from = askingFromView(req.id);

  /* NOBODY HAS JOINED YET (items 33, 34).

     The map still renders, with the person's own pin on it, because a screen
     that says "no one is here" and shows nothing at all tells them nothing
     about where "here" even is.

     The filter list is NOT shown, here or anywhere. Rejections are recorded
     in the store alone: naming who else exists and why they were excluded
     explains the rules at the cost of the people named (2026-12-02 review). */
  if (people.length === 0) {
    return (
      <div className="wrap">
        <Link href={backHref} className="back">{cameFrom === "home" ? "← Home" : "← Back"}</Link>

        <div className="page-head">
          <div>
            <h1 className="h1" style={{ fontSize: 26 }}>{req.questionText}</h1>
            <span className="meta">Near {areaName}</span>
          </div>
        </div>

        <div className="cols">
          <div className="col">
            {/* PM 2026-12-07: a slider, not a button. The radius runs from
                the person's own pin, the circle follows the handle, and
                anyone inside it appears as a red pin with their name. */}
            <RadiusFinder
              requestId={req.id}
              areaName={from.areaName}
              landmarkName={from.landmarkName}
              plot={from.plot}
              areaCentroid={areasModule.areaById(from.areaId)?.centroid ?? cityCentre}
              candidates={nearbyLocals(req)}
              maxKm={PEOPLE_RADIUS_KM}
            />
            <p className="muted" style={{ margin: 0, fontSize: 11 }}>
              Pins show neighbourhoods and public landmarks only, never an exact location.
            </p>
          </div>

          <div className="col">
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong className="h2">No one near {areaName} has joined yet</strong>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                Ally is new in this area. Your question is saved, and the moment someone nearby joins
                and chooses to answer questions, Ally can ask them.
              </p>
              {/* The "Try a wider area" button that stood here is gone (PM
                  2026-12-07). It threw the person back to the ask form to
                  guess a different area, with no way to see whether that
                  one had anybody in it either. The slider beside the map
                  answers the actual question - how far out is the nearest
                  person - while you drag it. */}
            </div>

            {location === "outside" && (
              <div role="alert" className="notice notice-warn">
                <strong>You seem to be outside {cityName}.</strong> Ally curates for the city you
                are setting up in. Choose an area below instead.
              </div>
            )}

            <LocationPicker
              requestId={req.id}
              areas={areasModule.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
              areaId={from.areaId}
              landmarkName={from.landmarkName}
            />
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <Link href="/chats" className="btn" style={{ display: "inline-flex", justifyContent: "center" }}>
            Next → see your chats
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap">
      <Link href={backHref} className="back">{cameFrom === "home" ? "← Home" : "← Back"}</Link>

      <div className="page-head">
        <div>
          <h1 className="h1" style={{ fontSize: 26 }}>{req.questionText}</h1>
          <span className="meta">
            {people.length} {people.length === 1 ? "person" : "people"}{" "}
            {req.areaOnly
              ? `of ${areaName} were asked (housing: this area only)`
              : req.radiusKm !== 20
                ? `within ${req.radiusKm} km of ${areaName} were asked`
                : `near ${areaName} ${people.length === 1 ? "was" : "were"} asked`}
          </span>
        </div>
      </div>

      <PeopleBoard
        requestId={req.id}
        areaName={areaName}
        centreName={area?.name ?? ""}
        centre={area?.centroid ?? cityCentre}
        people={people}
        isCompany={req.kind === "company"}
      />

      {/* PM 2026-12-16: after Ask, the question is fixed (it is the heading
          above, not editable) and this screen is the map of everyone
          notified. "Next" below the map lands on the chat list, where this
          question is on top. Back above returns to the curation screen. */}
      <div style={{ marginTop: 14 }}>
        <Link href="/chats" className="btn" style={{ display: "inline-flex", justifyContent: "center" }}>
          Next → see your chats
        </Link>
      </div>

      {/* The people who were filtered out are recorded in the store — every
          rejection with its reason, which the behaviour tests assert — but
          they are NEVER shown to the person: naming who else exists and why
          they were excluded explains the rules at the cost of the people
          named. The map shows who IS here.

          PM feedback 2026-12-07, verbatim: "there shouldn't be any Ask
          Local button in the satellite screen." This screen IS the answer
          to an ask-locals - the people near you were asked, and the map
          shows who is here - so asking again from here said the same thing
          twice. The CTA is gone; the ask screens own asking. */}
    </div>
  );
}
