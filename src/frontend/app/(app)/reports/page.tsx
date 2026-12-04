/* Reports (item 21)

   Three reports, in the order the request named them:

     1. Helping others, and its impact — totals only, never an individual
        newcomer (R-32), with the small-cohort suppression that rule needs.
     2. Settle-in progress — the plan's progress and the four settled
        questions at days 30, 60 and 90 (R-31).
     3. Rhythm report — the same figures the Rhythm screen shows inline.

   Abuse reports are NOT here. They live at /me/reports, reached from the
   Emergency screen and from a chat's Report profile, because filing one is
   something you do about a person, not a report you read about yourself. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import {
  IMPACT_MIN_COHORT, currentUser, impactView, planView, progressView, rhythmDays, rhythmProgress,
} from "@/lib/store";
import { cities as seedCities } from "@/lib/seed";
import { RhythmCharts } from "@/components/RhythmCharts";
import { RhythmProgress } from "@/components/RhythmProgress";
import { LanternIcon } from "@/components/Lantern";
import { SettledCard, NpsCard } from "../me/progress/SurveyCards";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { week } = await searchParams;
  const weeksBack = Math.max(0, Math.min(520, Number(week) || 0));

  const v = progressView();
  const plan = planView();
  const impact = impactView();
  const planPct = Math.round((plan.progress.done / Math.max(1, plan.progress.total)) * 100);

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Reports</h1>
          {/* The city is never asked in onboarding — Ally covers one city —
              so the label reads the person's own city record, not a typed-in
              name that would survive the second city by mistake. */}
          <p className="meta" style={{ margin: 0 }}>
            {currentUser().arrivedOn
              ? `Day ${v.dayCount} in ${seedCities.find((c) => c.id === currentUser().cityId)?.name ?? "your city"}`
              /* PM rule 2026-12-04 ("Why should user be interested in the
                 count?"): the count sentence is gone; the state is enough. */
              : "Not arrived yet"}
          </p>
        </div>
      </div>

      {/* ═══════════ 1. helping others, and its impact ═══════════ */}
      <p className="label" style={{ textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 11, margin: "8px 0 -8px" }}>
        Helping others
      </p>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div>
            <span className="label" style={{ margin: 0 }}>People you&apos;ve helped</span>
            <strong style={{ display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 36, lineHeight: 1.1 }}>
              {impact.peopleHelped}
            </strong>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="label" style={{ margin: 0 }}>Lanterns</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
              <LanternIcon size={22} />
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 36, lineHeight: 1.1, color: "var(--lantern)" }}>
                {impact.lanterns}
              </strong>
            </span>
          </div>
        </div>

        <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
          A Lantern is earned only when the person says the help was meaningful. Replying alone earns
          none, and no answer is not a yes.
        </span>

        {impact.peopleHelped < IMPACT_MIN_COHORT ? (
          <span className="notice notice-info" style={{ fontSize: 13 }}>
            How the people you helped are getting on appears once you have helped a few more. Below
            that, a breakdown would point at one person (R-32).
          </span>
        ) : (
          <Link href="/me/impact" style={{ fontSize: 13 }}>See the full breakdown</Link>
        )}
      </div>

      {/* ═══════════ 2. settle-in progress ═══════════ */}
      <p className="label" style={{ textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 11, margin: "12px 0 -8px" }}>
        Settle-in progress
      </p>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row">
          <strong className="h2" style={{ fontSize: 15 }}>Your plan</strong>
          <Link href="/plan" style={{ fontSize: 13 }}>Open</Link>
        </div>
        <span className="meta">{plan.progress.done} of {plan.progress.total} done</span>
        <span className="bar" aria-hidden="true"><span style={{ width: `${planPct}%` }} /></span>
        <span className="meta">
          Next: {plan.groups.flatMap((g) => g.steps).find((s) => s.status === "todo")?.title ?? "all done"}
        </span>
      </div>

      {v.checkpoints.length === 0 ? (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong className="h2" style={{ fontSize: 15 }}>How settled do you feel?</strong>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
            Ally asks four questions at day 30, day 60 and day 90, so you can see the change rather
            than guess at it. The first set arrives on day 30.
          </span>
          {30 - v.dayCount > 0 && (
            <span className="muted" style={{ fontSize: 12 }}>{30 - v.dayCount} days to go.</span>
          )}
        </div>
      ) : (
        v.checkpoints.map((c) => (
          <div key={c.dayIndex} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p className="label">Day {c.dayIndex}</p>
            {c.parts.map((p) => (
              <SettledCard
                key={p.part}
                part={p.part}
                question={p.question}
                dayIndex={c.dayIndex}
                score={p.score}
              />
            ))}
          </div>
        ))
      )}

      {v.npsDue && <NpsCard />}

      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2" style={{ fontSize: 15 }}>Your month so far</strong>
        <Row label="Regular places" value={v.report.regularPlaces.length ? v.report.regularPlaces.join(", ") : "none yet"} />
        <Row label="People you've talked to" value={v.report.peopleMet.length ? v.report.peopleMet.join(", ") : "nobody yet"} />
        <Row label="Conversations that helped" value={String(v.report.helped)} />
      </div>

      {/* a suggestion per gap */}
      {v.gaps.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p className="label">Where Ally could help</p>
          {v.gaps.map((g) => (
            <Link
              key={g.kind}
              href={g.href}
              className="card flat row"
              style={{ textDecoration: "none", color: "var(--ink)" }}
            >
              <span style={{ fontSize: 14 }}>{g.suggestion}</span>
              <span style={{ color: "var(--accent-deep)", fontSize: 13, whiteSpace: "nowrap" }}>Open</span>
            </Link>
          ))}
        </div>
      )}

      {/* ═══════════ 3. rhythm report ═══════════ */}
      <p className="label" style={{ textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 11, margin: "12px 0 -8px" }}>
        Rhythm
      </p>
      <RhythmProgress days={rhythmDays(weeksBack)} weeksBack={weeksBack} basePath="/reports" />

      <RhythmCharts {...rhythmProgress()} />

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Ally keeps helping past day 90, until you say you&apos;re settled. Then it asks whether
        you&apos;d like to help the next newcomers, and you can say no.
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ fontSize: 14, gap: 16 }}>
      <span className="muted">{label}</span>
      <span style={{ textAlign: "right" }}>{value}</span>
    </div>
  );
}
