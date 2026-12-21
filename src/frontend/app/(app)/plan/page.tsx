/* S13 - Settle-in plan (Journey 6, R-20)

   Every step comes from checked content and shows its source. A hint is a
   suggestion, never a deadline: no overdue state, no red, no missed-step
   count, because it depends on how busy the person is (Journey 6). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { currentUser, ensureCityPlanContent, planView, seed } from "@/lib/store";
import { PlanSection } from "./PlanSection";
import { PlanHeader } from "./PlanHeader";

/* The PM's sequence (feedback 2026-12-07): housing first, then the home,
   then the essential stores and medical, then everyday and personal, then
   food and free time, then getting around, then formalities. */
const GROUP_LABEL: Record<string, string> = {
  area: "Housing",
  home: "Setting up the home",
  essentials: "Essential stores and medical",
  everyday: "Everyday and personal",
  leisure: "Eating out and free time",
  transport: "Getting around",
  formalities: "Formalities",
};
/* Every section renders, even when empty, so any item can be dragged onto
   ANY of them (PM 2026-12-16) - an empty section is a drop target that says
   so. The one exception is an empty "Formalities": it is not rendered below
   the Getting-around card at all (see PlanSection). */
const GROUP_ORDER = Object.keys(GROUP_LABEL);

export default async function PlanPage() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  /* PM rule 2026-12-09, verbatim: "Remove seeded data - Bangalore. Always
     inform about the city the user has moved to. Fetch data about the city
     from latest credible sources only considering today's date". The
     plan's words are fetched for the person's own city as of today before
     the view is read; the source line below names their city, and the
     checked date is today's. */
  await ensureCityPlanContent();
  /* Any city (2026-12-03): the label names the person's own city. */
  const cityName = seed.cities.find((c) => c.id === currentUser().cityId)?.name ?? "your city";

  const { groups, info, hasPlace, progress } = planView();
  const allBasicsDone = groups
    .filter((g) => ["area", "home", "essentials"].includes(g.group))
    .every((g) => g.steps.every((s) => s.status !== "todo"));
  const everyStep = groups.flatMap((g) => g.steps);

  return (
    <div className="wrap mid pl" data-filter="all">
      {/* The count, the All / To do / Done filter and the five-segment
          bar (PM 2026-12-21, with the reference). The filter is a view:
          it writes data-filter above and the stylesheet hides what it is
          not showing, so no row is unmounted and nothing half-typed is
          lost. */}
      <PlanHeader done={progress.done} total={progress.total} />
      {/* Category-wise sections, all on one screen, in the plan's own
          order: housing first, then setting up the home, essentials,
          everyday, eating out, getting around, formalities. Each row has
          a slide for done / not done, a rename, its own dates, and a small
          x to remove it; the + at the foot adds the person's own item. */}
      {/* PM 2026-12-16: every section is a drop target, so all seven render
          in the plan's own order - empty ones included, except an empty
          "Formalities", which must not show below the Getting-around card
          (PlanSection returns null for it). */}
      <div className="pl-sections">
      {GROUP_ORDER.map((g) => (
        <PlanSection
          key={g}
          group={g}
          label={GROUP_LABEL[g] ?? g}
          steps={groups.find((x) => x.group === g)?.steps ?? []}
          info={g === "transport" ? info : []}
        />
      ))}
      </div>

      {/* PM 2026-12-18: NO "Add" CTA after "Getting around" (or anywhere on
          this screen) - "Add another item" must never be shown. The
          AddPlanItem control is gone from the plan page entirely. */}

      {allBasicsDone && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2">The basics are done</strong>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
            This is where Ally shifts from setting up to settling in: a routine you keep, and people
            to spend time with.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/rhythm" className="btn2" style={{ flex: 1, minWidth: 150 }}>Build a rhythm</Link>
            <Link href="/ask?mode=company" className="btn" style={{ flex: 1, minWidth: 150 }}>Find company</Link>
          </div>
        </div>
      )}

      {/* PM 2026-12-07: "remove ask locals from settle in plan screem".
          It had already been cut from five copies to one (item 17); this
          takes the last. The plan is a checklist of things Ally itself
          has checked for this city, and a standing offer to go and ask
          someone else sat oddly under it. Asking locals is a whole
          screen of its own, reachable from Home and from the ask bar. */}
      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Every step here comes from Ally&apos;s own checked content for {cityName}, with a named owner
        and a review date. Timings are suggestions, not deadlines. Anything here you would rather ask
        a person about, you can.
      </p>
    </div>
  );
}
