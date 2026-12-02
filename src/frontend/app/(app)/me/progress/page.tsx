/* S18 — Your progress (Journeys 7B, 12, R-31)

   The North Star instrument. Four questions at days 30, 60 and 90, as 1-5
   taps, ONE PER CARD, so someone answering on a phone between things can
   answer one and stop.

   The four scores are stored and NOT combined. PRD 5.1 leaves how they make
   "settled" to be decided after research, so no composite is computed here.

   NPS is asked after onboarding and at day 90 only. Never weekly. */

import Link from "next/link";
import { progressView } from "@/lib/store";
import { SettledCard, NpsCard } from "./SurveyCards";

export default function ProgressPage() {
  const v = progressView();

  return (
    <div className="wrap mid">
      <Link href="/me" className="back">← Me</Link>
      <h1 className="h1">Your progress</h1>
      <p className="meta" style={{ margin: 0 }}>Day {v.dayCount} in Bengaluru</p>

      {/* ---------- this week ---------- */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <strong className="h2">This week</strong>

        <Block label="Done" items={v.weekly.done} empty="Nothing ticked off yet." tone="safe" />
        <Block label="Still to do" items={v.weekly.pending} empty="Your plan is clear." tone="muted" />
        <Block label="Coming up" items={v.weekly.next} empty="No regular slots yet." tone="muted" />

        <span className="muted" style={{ fontSize: 12 }}>
          This is the in-app version of your weekly check-in. Everything Ally follows up on rides
          here, rather than arriving as separate messages.
        </span>
      </div>

      {/* ---------- the four settled questions ---------- */}
      {v.checkpoints.length === 0 ? (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong className="h2">How settled do you feel?</strong>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
            Ally asks four questions at day 30, day 60 and day 90, so you can see the change rather
            than guess at it. The first set arrives on day 30.
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            {30 - v.dayCount > 0 ? `${30 - v.dayCount} days to go.` : ""}
          </span>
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

      {/* ---------- the report ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Your month so far</strong>
        <Row label="Regular places" value={v.report.regularPlaces.length ? v.report.regularPlaces.join(", ") : "none yet"} />
        <Row label="People you've talked to" value={v.report.peopleMet.length ? v.report.peopleMet.join(", ") : "nobody yet"} />
        <Row label="Conversations that helped" value={String(v.report.helped)} />
      </div>

      {/* ---------- a suggestion per gap ---------- */}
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

      {/* ---------- invite, at a moment the value is clear ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Know someone else moving here?</strong>
        <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
          A local helped you in your first fortnight. Ally can do the same for them. There is no
          reward for inviting anyone: every new person just makes Ally more useful for the people
          already on it.
        </span>
        <button type="button" className="btn2">Invite a friend</button>
      </div>

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Ally keeps helping past day 90, until you say you&apos;re settled. Then it asks whether
        you&apos;d like to help the next newcomers, and you can say no.
      </p>
    </div>
  );
}

function Block({
  label, items, empty, tone,
}: {
  label: string;
  items: string[];
  empty: string;
  tone: "safe" | "muted";
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="label" style={{ margin: 0 }}>{label}</span>
      {items.length === 0 ? (
        <span className="muted" style={{ fontSize: 14 }}>{empty}</span>
      ) : (
        items.map((i) => (
          <span key={i} style={{ fontSize: 14, color: tone === "safe" ? "var(--safe-ink)" : "var(--ink)" }}>
            {tone === "safe" ? "✓ " : "· "}
            {i}
          </span>
        ))
      )}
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
