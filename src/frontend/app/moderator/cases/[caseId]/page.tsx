/* S20 — case detail.

   The conversation appears ONLY when the reporter shared it. It is not fetched
   and hidden: when the flag is false the store never fetches it at all
   (PRD 9.4). */

import Link from "next/link";
import { notFound } from "next/navigation";
import { caseById } from "@/lib/store";
import { Avatar } from "@/components/Trust";
import { decideCaseAction } from "@/lib/actions";

const ACTIONS = [
  { id: "no_action", label: "No action", tone: "btn2" },
  { id: "relabel_broker", label: "Relabel as broker", tone: "btn2" },
  { id: "relabel_business", label: "Relabel as business", tone: "btn2" },
  { id: "request_valid_id", label: "Ask for a valid ID", tone: "btn2" },
  { id: "uphold_remove", label: "Uphold and remove", tone: "danger" },
];

/* The ID check's own outcomes. A pass verifies the person and writes the
   document's name and age group onto their profile BY DEFAULT — the
   document is the source of truth, so there is no second confirmation. */
const ID_ACTIONS = [
  { id: "verify_id", label: "Verify — accept the ID", tone: "btn" },
  { id: "reject_id", label: "Reject the ID", tone: "danger" },
];

/* This route reads live application state, so it is rendered per request.
   A statically prerendered copy would bake the seed in and lose every
   interaction. */
export const dynamic = "force-dynamic";

export default async function CaseDetailPage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  const { caseId } = await params;
  const c = caseById(caseId);
  if (!c) notFound();

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-to)" }}>
      <main className="main">
        <div className="wrap mid">
          <Link href="/moderator" className="back">← Queue</Link>

          <div className="row" style={{ alignItems: "flex-start" }}>
            <h1 className="h1" style={{ fontSize: 26 }}>
              {c.case.kind.replace(/_/g, " ")} case
            </h1>
            <span className={c.case.breaching ? "pill pill-warn" : "pill pill-neutral"}>
              urgency {c.case.urgency}
            </span>
          </div>

          <p className="meta" style={{ margin: 0 }}>{c.case.triageReason}</p>

          {/* ---------- both profiles ---------- */}
          <div className="cols-even">
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="label" style={{ margin: 0 }}>Reported</span>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <Avatar initials={c.subject.initials} size={40} />
                <span>
                  <strong className="h2" style={{ fontSize: 15 }}>{c.subject.displayName}</strong>
                  <span className="meta" style={{ display: "block" }}>
                    {c.subject.areaName} · {c.subject.lanterns} Lanterns
                  </span>
                </span>
              </div>
              <span className={c.subject.verified ? "pill pill-safe" : "pill pill-warn"} style={{ alignSelf: "flex-start" }}>
                {c.subject.verified ? "Verified" : "Unverified"}
              </span>
              <span className="meta">Prior reports against them: {c.priorReports}</span>
            </div>

            {c.reporter && (
              <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="label" style={{ margin: 0 }}>Reported by</span>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <Avatar initials={c.reporter.initials} size={40} />
                  <span>
                    <strong className="h2" style={{ fontSize: 15 }}>{c.reporter.displayName}</strong>
                    <span className="meta" style={{ display: "block" }}>{c.reporter.areaName}</span>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* ---------- the report ---------- */}
          {c.report && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <strong className="h2">What they said</strong>
              <span className="pill pill-neutral" style={{ alignSelf: "flex-start" }}>
                {c.report.reason.replace(/_/g, " ")}
              </span>
              {c.report.details && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>{c.report.details}</p>}
            </div>
          )}

          {/* ---------- the conversation, only with consent ---------- */}
          {c.conversation ? (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="row">
                <strong className="h2">The reported conversation</strong>
                <span className="pill pill-accent">Shared by the reporter</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {c.conversation.map((m) => (
                  <div key={m.id} style={{ fontSize: 14, lineHeight: 1.5 }}>
                    <strong>{m.senderName}: </strong>
                    {m.body}
                    {m.status === "blocked" && (
                      <span className="pill pill-warn" style={{ marginLeft: 6 }}>blocked, never delivered</span>
                    )}
                  </div>
                ))}
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                You can read this only because the reporter chose to share it. This read is logged.
              </span>
            </div>
          ) : (
            <div className="notice notice-info">
              <strong>No conversation to read.</strong>
              <span style={{ display: "block", marginTop: 4 }}>
                {c.report
                  ? "The reporter did not share it, so it was never fetched. Decide on the reason, the details and the profiles."
                  : "This case did not come from a reported conversation."}
              </span>
            </div>
          )}

          {/* ---------- the ID, when this is the ID check ---------- */}
          {c.idRead && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <strong className="h2">The ID they submitted</strong>
              <span style={{ fontSize: 15 }}>Name on the ID: <strong>{c.idRead.name}</strong></span>
              <span style={{ fontSize: 15 }}>
                Date of birth on the ID: <strong>{c.idRead.dob}</strong> (age group {c.idRead.band})
              </span>
              {c.idRead.mismatch ? (
                <span className="notice notice-warn" style={{ fontSize: 13 }}>
                  {c.idRead.mismatch}. Verifying updates the profile to the ID by default.
                </span>
              ) : (
                <span className="muted" style={{ fontSize: 13 }}>
                  The name and the age group match the profile.
                </span>
              )}
              <span className="muted" style={{ fontSize: 12 }}>
                In this build the name and date of birth are typed from the photo at upload; in the
                shipped product the document reader reads them. Either way the bytes of the
                document are not kept here.
              </span>
            </div>
          )}

          {/* ---------- decide ---------- */}
          <form action={decideCaseAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input type="hidden" name="caseId" value={c.case.id} />
            <strong className="h2">Decide</strong>

            <label className="field">
              Why
              <textarea name="rationale" className="textarea" placeholder="Recorded with your name and the time." required />
            </label>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {(c.case.kind === "id_check" ? [...ID_ACTIONS, ...ACTIONS] : ACTIONS).map((a) => (
                <button
                  key={a.id}
                  type="submit"
                  name="action"
                  value={a.id}
                  className={a.tone}
                  style={{ width: "100%" }}
                >
                  {a.label}
                </button>
              ))}
            </div>

            <span className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
              Upholding removes the account, loses all their Lanterns, tells them why with the
              messages as proof, and shows the reporter the outcome. A removed person can&apos;t come
              back.
            </span>
          </form>
        </div>
      </main>
    </div>
  );
}
