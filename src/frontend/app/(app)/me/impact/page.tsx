/* S19 — Your impact, for helpers (Journeys 12, 14, R-32)

   Totals only. No report reveals any individual newcomer, which is the whole
   done-when of R-32.

   Below a small cohort the four outcome breakdowns are SUPPRESSED, because
   "1 of 1 person you helped feels settled" identifies that person to their
   helper. That rule is not in the PRD; it is the only way to satisfy R-32 at
   the numbers Ally will actually have at launch, and it is flagged as an added
   engineering decision in docs/specs/progress-metrics-and-surveys.md. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { IMPACT_MIN_COHORT, impactView } from "@/lib/store";

export default async function ImpactPage() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const v = impactView();

  return (
    <div className="wrap mid">
      <Link href="/reports" className="back">← Reports</Link>
      <h1 className="h1">Your impact</h1>
      <p className="meta" style={{ margin: 0 }}>
        Shown as {v.helperName} would see it. Weekly or monthly, as the helper chooses.
      </p>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div>
            <span className="label" style={{ margin: 0 }}>People you&apos;ve helped</span>
            <strong style={{ display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 40, lineHeight: 1.1 }}>
              {v.peopleHelped}
            </strong>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="label" style={{ margin: 0 }}>Lanterns</span>
            <strong style={{ display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 40, lineHeight: 1.1, color: "var(--lantern)" }}>
              {v.lanterns}
            </strong>
          </div>
        </div>

        {v.badge && <span className="pill pill-accent" style={{ alignSelf: "flex-start", fontSize: 12, padding: "6px 12px" }}>{v.badge} badge</span>}

        <hr className="divider" />

        {v.suppressedForSmallCohort ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <strong className="h2" style={{ fontSize: 15 }}>How they got on</strong>
            <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
              Ally shows this once you&apos;ve helped {IMPACT_MIN_COHORT} people. Below that, a
              breakdown would point straight at one person, and what they told Ally about feeling
              settled is theirs, not yours.
            </span>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2" style={{ fontSize: 15 }}>How they got on</strong>
            <Row label="Found a place" value={v.outcomes!.foundPlace} total={v.peopleHelped} />
            <Row label="Keep a weekly routine" value={v.outcomes!.keepRhythm} total={v.peopleHelped} />
            <Row label="Found company" value={v.outcomes!.foundCompany} total={v.peopleHelped} />
            <Row label="Say they feel settled" value={v.outcomes!.feelSettled} total={v.peopleHelped} />
          </div>
        )}

        <span className="muted" style={{ fontSize: 12 }}>
          Totals only. You never see which newcomer said what, or who they are.
        </span>
      </div>

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Thank you</strong>
        <span style={{ fontSize: 14, lineHeight: 1.6 }}>
          You lit the way for someone who knew nobody here. That is what a Lantern is for.
        </span>
        <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
          Lanterns are earned only when the person says the help was meaningful. Replying alone
          earns none, and nobody can buy one. There are no discounts or offers attached to them.
        </span>
      </div>

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Know another local who&apos;d help?</strong>
        <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
          Ally only works in an area once enough people here are willing to answer. More helpers
          means faster answers for everyone, including you.
        </span>
        <button type="button" className="btn2">Invite another local to help</button>
        <span className="muted" style={{ fontSize: 12 }}>
          Offered at 30, 60 and 90 days after becoming a helper, alongside one question about whether
          you&apos;d recommend helping on Ally.
        </span>
      </div>
    </div>
  );
}

function Row({ label, value, total }: { label: string; value: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((value / total) * 100);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div className="row" style={{ fontSize: 14 }}>
        <span>{label}</span>
        <strong>{value} of {total}</strong>
      </div>
      <span className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
