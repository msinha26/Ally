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
  askingFromView, landmarksIn, matchHelpers, notifiedFor, publicPerson, requestById, seed, userById,
} from "@/lib/store";
import { AskLocalsCta } from "@/components/AskLocals";
import { backFromPeopleMap } from "@/lib/map";
import { PeopleBoard } from "./PeopleBoard";
import { YourPinMap } from "./YourPinMap";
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

  const { requestId } = await params;
  const { location, from: cameFrom } = await searchParams;
  const backHref = backFromPeopleMap(cameFrom, requestId);
  const req = requestById(requestId);
  if (!req) notFound();

  const area = seed.areaById(req.areaId ?? "");
  const areaName = area?.name ?? "your area";

  /* Run the matcher so the page shows live rule output rather than a snapshot.
     filteredOut is what makes a thin result explainable. */
  const outcome = matchHelpers(req);
  const notified = notifiedFor(req.id);

  const people = notified
    .sort((a, b) => a.rank - b.rank)
    .map((n) => {
      const u = userById(n.helperId)!;
      const pa = seed.areaById(u.homeAreaId ?? "")!;
      return {
        person: publicPerson(n.helperId)!,
        areaName: pa.name,
        plot: pa.plot,
        /* The AREA's centroid. The page never holds this person's own
           position, so the map cannot leak one (PRD 8.3). */
        areaCentroid: { lat: pa.centroid.lat, lng: pa.centroid.lng },
        replied: n.repliedAt !== null,
        matchReason: n.matchReason as Record<string, unknown>,
      };
    });

  const from = askingFromView(req.id);

  /* NOBODY HAS JOINED YET (items 33, 34).

     The map still renders, with the person's own pin on it, because a screen
     that says "no one is here" and shows nothing at all tells them nothing
     about where "here" even is.

     The filter list is NOT shown. "Why these people and not others" explains a
     thin result; with no result at all it is seven strangers' names and the
     reasons they were excluded, which is noise at best and uncomfortable at
     worst. It returns as soon as there is a result to explain. */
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
            <YourPinMap
              areaName={from.areaName}
              landmarkName={from.landmarkName}
              plot={from.plot}
              areaCentroid={seed.areaById(from.areaId)?.centroid ?? seed.areas[0].centroid}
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
              {/* No "see what Ally found" here: this screen is reached FROM
                  that screen, so it would send the person back where they
                  just came from. The back link above already does it. */}
              <Link href={`/ask?area=${req.areaId}`} className="btn2">Try a wider area</Link>
            </div>

            {location === "outside" && (
              <div role="alert" className="notice notice-warn">
                <strong>Ally isn&apos;t in your city yet.</strong> You seem to be outside Bengaluru.
                Choose an area below instead.
              </div>
            )}

            <LocationPicker
              requestId={req.id}
              areas={seed.areas.map((a) => ({ id: a.id, name: a.name }))}
              landmarks={landmarksIn(from.areaId).map((l) => ({ id: l.id, name: l.name }))}
              areaId={from.areaId}
              landmarkName={from.landmarkName}
            />
          </div>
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
            {people.length} {people.length === 1 ? "person" : "people"} near {areaName}{" "}
            {people.length === 1 ? "was" : "were"} asked
          </span>
        </div>
      </div>

      <PeopleBoard
        requestId={req.id}
        areaName={areaName}
        centreName={area?.name ?? ""}
        centre={area?.centroid ?? seed.areas[0].centroid}
        people={people}
        isCompany={req.kind === "company"}
      />

      {/* Only ever shown beside a result it explains (item 34). */}
      {outcome.filteredOut.length > 0 && (
        <WhyNobody filtered={outcome.filteredOut} areaName={areaName} />
      )}

      <AskLocalsCta
        question={req.questionText}
        note="Asks the same question again, to whoever has joined since."
      />
    </div>
  );
}

/* Showing the rules at work beside a thin result. Not in the PRD's screen
   spec, and included because it is the clearest way to demonstrate that the
   hard filters are filters and not ranking penalties.

   NEVER rendered when the result is empty (item 34): with nobody to compare
   against it stops explaining anything and becomes a list of strangers'
   names with reasons attached. A production build would move it behind an
   internal view. */
function WhyNobody({
  filtered, areaName,
}: {
  filtered: Array<{ name: string; reason: string }>;
  areaName: string;
}) {
  return (
    <details className="card flat" style={{ fontSize: 13 }}>
      <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
        Why these people, and not others ({filtered.length} filtered out)
      </summary>
      <ul style={{ margin: "10px 0 0", paddingLeft: 18, lineHeight: 1.7 }} className="muted">
        {filtered.map((f, i) => (
          <li key={i}>
            <strong style={{ color: "var(--ink)" }}>{f.name}</strong> {f.reason}
          </li>
        ))}
      </ul>
      <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>
        Distance, opt-in and each helper&apos;s own limits are hard filters, not preferences. Nobody
        more than 20 km from {areaName} is notified, and for company nobody outside Bengaluru ever is.
      </p>
    </details>
  );
}
