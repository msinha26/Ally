/* S13 — Settle-in plan (Journey 6, R-20)

   Every step comes from checked content and shows its source. A hint is a
   suggestion, never a deadline: no overdue state, no red, no missed-step
   count, because it depends on how busy the person is (Journey 6). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { currentUser, planView, seed } from "@/lib/store";
import { PlanStepRow } from "./PlanStepRow";
import { AskLocalsCta } from "@/components/AskLocals";

const GROUP_LABEL: Record<string, string> = {
  area: "Area",
  home: "Setting up the home",
  essentials: "Essentials",
  transport: "Getting around",
  formalities: "Formalities",
};

export default async function PlanPage() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  /* Any city (2026-12-03): the label names the person's own city. */
  const cityName = seed.cities.find((c) => c.id === currentUser().cityId)?.name ?? "your city";

  const { groups, progress } = planView();
  const pct = Math.round((progress.done / Math.max(1, progress.total)) * 100);
  const allBasicsDone = groups
    .filter((g) => ["area", "home", "essentials"].includes(g.group))
    .every((g) => g.steps.every((s) => s.status !== "todo"));

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Your settle-in plan</h1>
          <p className="meta" style={{ margin: 0 }}>
            {progress.done} of {progress.total} done · most urgent first
          </p>
        </div>
        <span className="pill pill-accent" style={{ fontSize: 13, padding: "6px 12px" }}>{pct}%</span>
      </div>
      <span className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>

      {groups.map((g) => (
        <div key={g.group} className="section">
          <p className="label">{GROUP_LABEL[g.group] ?? g.group}</p>
          {g.steps.map((s) => (
            <PlanStepRow key={s.id} step={s} />
          ))}
        </div>
      ))}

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

      {/* ONE ask-locals, for the plan (item 17). It used to sit on every step,
          which made the same offer five times over and read as a dead end
          rather than an option. */}
      <AskLocalsCta
        question="I have questions about my settle-in plan"
        note="People who live near you see your question. Nobody is contacted until you tap."
      />

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Every step here comes from Ally&apos;s own checked content for {cityName}, with a named owner
        and a review date. Timings are suggestions, not deadlines. Anything here you would rather ask
        a person about, you can.
      </p>
    </div>
  );
}
