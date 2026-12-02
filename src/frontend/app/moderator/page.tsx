/* S20 — Moderator console (Journeys 1, 15, R-29)

   The same web app behind a role (PRD 10.1), which is why it lives outside the
   newcomer tab shell but inside the same application.

   The queue is ordered by urgency then SLA, harassment and safety first, and
   cases close to six hours are marked. */

import Link from "next/link";
import { queue } from "@/lib/store";
import { MODERATION_SLA_HOURS } from "@/lib/rules";

const KIND_LABEL: Record<string, string> = {
  report: "Report",
  ai_flag: "AI flag",
  id_check: "Failed ID",
  distress: "Distress",
  misuse: "Misuse",
  underage: "Possibly under 18",
};

/* This route reads live application state, so it is rendered per request.
   A statically prerendered copy would bake the seed in and lose every
   interaction. */
export const dynamic = "force-dynamic";

export default function ModeratorPage() {
  const cases = queue();

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-to)" }}>
      <main className="main">
        <div className="wrap">
          <div className="row">
            <div>
              <h1 className="h1">Moderator console</h1>
              <p className="meta" style={{ margin: "4px 0 0" }}>
                Every case decided within {MODERATION_SLA_HOURS} hours. Most urgent first.
              </p>
            </div>
            <Link href="/home" className="btn2" style={{ minWidth: 120 }}>Back to Ally</Link>
          </div>

          {cases.length === 0 ? (
            <div className="card flat">
              <strong className="h2">The queue is clear</strong>
              <p className="muted" style={{ fontSize: 14, margin: "6px 0 0" }}>
                Nothing waiting. Decided cases stay in the record and are kept for a year.
              </p>
            </div>
          ) : (
            <div className="col">
              {cases.map((c) => (
                <Link
                  key={c.id}
                  href={`/moderator/cases/${c.id}`}
                  className={c.breaching || c.nearBreach ? "card" : "card flat"}
                  style={{
                    textDecoration: "none", color: "var(--ink)",
                    borderColor: c.breaching
                      ? "var(--danger)"
                      : c.nearBreach
                        ? "var(--accent)"
                        : "var(--border)",
                    display: "flex", flexDirection: "column", gap: 8,
                  }}
                >
                  <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                    <span style={{ minWidth: 0 }}>
                      <strong className="h2" style={{ fontSize: 15 }}>
                        {KIND_LABEL[c.kind] ?? c.kind} · {c.subject.displayName}
                      </strong>
                      <span className="meta" style={{ display: "block", marginTop: 2 }}>
                        {c.triageReason}
                      </span>
                    </span>

                    <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                      <span className={urgencyClass(c.urgency)}>{urgencyLabel(c.urgency)}</span>
                      <span
                        style={{
                          fontSize: 12,
                          color: c.breaching ? "var(--danger)" : c.nearBreach ? "var(--warn-ink)" : "var(--ink-muted)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {timeLeft(c.slaDueAt)}
                      </span>
                    </span>
                  </div>

                  {c.nearBreach && !c.breaching && (
                    <span className="notice notice-warn" style={{ fontSize: 12 }}>
                      Close to the 6-hour deadline.
                    </span>
                  )}
                  {c.breaching && (
                    <span className="notice notice-danger" style={{ fontSize: 12 }}>
                      Past the 6-hour deadline. This case stays open and keeps alarming until it is
                      decided.
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}

          <div className="card flat" style={{ fontSize: 13, lineHeight: 1.6 }}>
            <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
              How this queue works
            </strong>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }} className="muted">
              <li>The AI only flags. A person decides every case.</li>
              <li>A reported conversation is readable only if the reporter chose to share it.</li>
              <li>Every action is logged: who, what, when. So is every read of a shared conversation.</li>
              <li>A case past its deadline is never auto-closed, because that would hide the failure.</li>
            </ul>
          </div>
        </div>
      </main>
    </div>
  );
}

function urgencyLabel(u: number): string {
  if (u >= 90) return "Critical";
  if (u >= 70) return "High";
  if (u >= 45) return "Medium";
  return "Low";
}

function urgencyClass(u: number): string {
  if (u >= 90) return "pill pill-warn";
  if (u >= 70) return "pill pill-accent";
  return "pill pill-neutral";
}

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return `${Math.abs(Math.round(ms / 60000))} min over`;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min left`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m left`;
}
