/* S10 — Locals map (Journeys 3, 4, 9)

   The map is never a tab. It only ever shows the people notified for ONE
   request, which is why this route always carries a request id: Ally has no
   directory of people nearby, because there are no public profiles (PRD 4.6).

   Pins sit at neighbourhood centroids and nowhere else. Several people in one
   area share an identical pin, which is the intended behaviour. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { matchHelpers, notifiedFor, publicPerson, requestById, seed, userById } from "@/lib/store";
import { NoLocals } from "@/components/States";
import { PeopleBoard } from "./PeopleBoard";

export default async function PeoplePage({
  params,
}: {
  params: Promise<{ requestId: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { requestId } = await params;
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
        replied: n.repliedAt !== null,
        matchReason: n.matchReason as Record<string, unknown>,
      };
    });

  if (people.length === 0) {
    return (
      <div className="wrap mid">
        <Link href={`/ask/${req.id}`} className="back">← Back</Link>
        <h1 className="h1">Locals near {areaName}</h1>
        <p className="meta" style={{ margin: 0 }}>{req.questionText}</p>
        <NoLocals
          areaName={areaName}
          housing={req.kind === "housing"}
          ownAnswerHref={req.picks.length > 0 || req.answer ? `/ask/${req.id}` : undefined}
        />
        {outcome.filteredOut.length > 0 && (
          <WhyNobody filtered={outcome.filteredOut} areaName={areaName} />
        )}
      </div>
    );
  }

  return (
    <div className="wrap">
      <Link href={`/ask/${req.id}`} className="back">← Back</Link>
      <h1 className="h1">Locals near {areaName}</h1>

      <p style={{ margin: 0, fontSize: 14, color: "var(--accent-ink)" }}>
        {req.questionText} · <strong>{people.length} {people.length === 1 ? "person" : "people"} were notified</strong>
      </p>

      <PeopleBoard
        requestId={req.id}
        areaName={areaName}
        centreName={area?.name ?? ""}
        people={people}
        isCompany={req.kind === "company"}
      />

      {outcome.filteredOut.length > 0 && (
        <WhyNobody filtered={outcome.filteredOut} areaName={areaName} />
      )}
    </div>
  );
}

/* Showing the rules at work. Not in the PRD's screen spec, and included
   because it is the clearest way to demonstrate that the hard filters are
   filters and not ranking penalties. A production build would move this behind
   an internal view. */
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
