/* S13 — Settle-in plan (Journey 6, R-20)

   Every step comes from checked content and shows its source. A hint is a
   suggestion, never a deadline: no overdue state, no red, no missed-step
   count, because it depends on how busy the person is (Journey 6). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { currentUser, ensureCityPlanContent, planView, seed } from "@/lib/store";
import { PlanStepRow } from "./PlanStepRow";
import { PlanSections } from "./PlanSections";
import { AddPlanItem } from "./AddPlanItem";
import { planAddCustomAction } from "@/lib/actions";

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
  const pct = Math.round((progress.done / Math.max(1, progress.total)) * 100);
  const allBasicsDone = groups
    .filter((g) => ["area", "home", "essentials"].includes(g.group))
    .every((g) => g.steps.every((s) => s.status !== "todo"));
  const everyStep = groups.flatMap((g) => g.steps);

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Your settle-in plan</h1>
          <p className="meta" style={{ margin: 0 }}>
            {progress.done} of {progress.total} done
          </p>
        </div>
        <span className="pill pill-accent" style={{ fontSize: 13, padding: "6px 12px" }}>{pct}%</span>
      </div>
      {/* PM 2026-12-07: "We don't need to write at the top that the urgent
          thing first or not first. It should be intuitive enough." One
          bar divided into the plan's own sections, in the plan's own
          order, each turning green as its steps are done - so the
          sequence is visible instead of captioned. */}
      {/* PM rule 2026-12-09, verbatim: "When the different subsections in
          the milestone are clicked one at a time, the correesponding
          questions which belong to the subsection must be displayed.
          This means that in the screen only those questions should be
          displayed which belong to selected subsections. By default,
          when user lands on the screen the 1st subsection must be
          selected. When a subsection is selected it will be slightly
          dark grayed." The subsections are the navigation now: clicking
          one shows only its questions, the first is selected on arrival,
          and the selected one is slightly dark grayed (the wash lives in
          the milestone bar, where the buttons live). */}
      <PlanSections
        sections={groups.map((g) => ({
          key: g.group,
          label: GROUP_LABEL[g.group] ?? g.group,
          done: g.steps.filter((x) => x.status === "done").length,
          total: g.steps.length,
          content: (
            <>
              <p className="label">{GROUP_LABEL[g.group] ?? g.group}</p>
              {g.group === "transport" && info.map((i) => (
                /* Fares are information, never a task (PM feedback 2026-12-07):
                   the getting-around card says which modes run in the city and
                   where the latest fare lives, and there is nothing to tick off. */
                <div key={i.id} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{i.title}</strong>
                  <span style={{ fontSize: 13, lineHeight: 1.6 }}>{i.bodyMd}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Source: {i.source.name}, last checked {i.source.lastCheckedAt}. Kept by {i.ownerName}.
                  </span>
                </div>
              ))}
              {g.steps.map((s) => (
                <PlanStepRow key={s.id} step={s} />
              ))}
            </>
          ),
        }))}
      />

      {/* PM 2026-12-07: "this educational text is not required because
          everyone knows housing is primary". The card explained that
          housing comes first and that place-dependent steps appear once
          there is a place. The first half is not news to anyone moving
          house; the second is now visible in the milestone bar, where
          those sections simply are not there yet. */}


      {/* The person's own items (PM feedback 2026-12-07, verbatim: "the user
          can have an option to add any item ... So one item could be find,
          you know, a dance class, either online or nearby. So the user
          should have an option to enter in the sequence in which she wants,
          like, she wants this learn dance class to be before this item"). */}
      <AddPlanItem steps={everyStep.map((x) => ({ id: x.id, title: x.title }))} />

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
