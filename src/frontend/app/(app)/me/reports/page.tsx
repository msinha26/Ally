/* S16 — Report and My reports (Journeys 11, 15, R-27, R-29)

   The "share this conversation" toggle is the most important control on this
   screen. It is explicit, it defaults to OFF, and it gates all moderator
   access to the conversation (PRD 9.4). A report with it off is still
   actionable: the moderator sees the reason, the details and both profiles. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { myReports, publicPerson, threadById } from "@/lib/store";
import { reportAction } from "@/lib/actions";

const REASONS = [
  { id: "harassment", label: "Harassment" },
  { id: "fake_profile", label: "Fake profile" },
  { id: "broker_unlabelled", label: "A broker who isn't labelled" },
  { id: "unsafe_behaviour", label: "Unsafe behaviour" },
  { id: "spam", label: "Spam" },
  { id: "other", label: "Something else" },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string; thread?: string; filed?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { subject, thread, filed } = await searchParams;
  const subjectPerson = subject ? publicPerson(subject) : null;
  const hasThread = thread ? Boolean(threadById(thread)) : false;
  const mine = myReports();

  return (
    <div className="wrap mid">
      <Link href="/settings" className="back">← Settings</Link>
      <h1 className="h1">{subjectPerson ? "Report someone" : "My reports"}</h1>

      {filed && (
        <div className="notice notice-info">
          Report received. A moderator decides within 6 hours, and you&apos;ll see the outcome here.
        </div>
      )}

      {/* ---------- the report sheet ---------- */}
      {subjectPerson && (
        <form action={reportAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <input type="hidden" name="subjectId" value={subjectPerson.id} />
          <input type="hidden" name="threadId" value={hasThread ? thread : ""} />

          <div className="row">
            <strong className="h2">About {subjectPerson.displayName}</strong>
            <span className={subjectPerson.verified ? "pill pill-safe" : "pill pill-warn"}>
              {subjectPerson.verified ? "Verified" : "Unverified"}
            </span>
          </div>

          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>What happened?</legend>
            {REASONS.map((r, i) => (
              <label key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, minHeight: 36 }}>
                <input
                  type="radio"
                  name="reason"
                  value={r.id}
                  defaultChecked={i === 0}
                  style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }}
                />
                {r.label}
              </label>
            ))}
          </fieldset>

          <label className="field">
            Anything else we should know?
            <textarea name="details" className="textarea" placeholder="Optional" />
          </label>

          {hasThread && (
            <label
              style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, padding: 12, borderRadius: 12, background: "var(--accent-soft)" }}
            >
              {/* Default OFF. This is the gate on all moderator thread access. */}
              <input
                type="checkbox"
                name="conversationShared"
                style={{ width: 20, height: 20, marginTop: 2, accentColor: "var(--accent-deep)" }}
              />
              <span>
                <strong>Share this conversation with the moderator</strong>
                <span style={{ display: "block", marginTop: 4, fontSize: 13 }} className="muted">
                  Without this, no one at Ally can read it. You can report without sharing: the
                  moderator still sees your reason, your details and both profiles.
                </span>
              </span>
            </label>
          )}

          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" name="blockToo" defaultChecked style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
            Block them too
          </label>

          <button type="submit" className="btn">Send the report</button>

          <span className="muted" style={{ fontSize: 12 }}>
            A blocked person is never told. A moderator decides within 6 hours.
          </span>
        </form>
      )}

      {/* ---------- my reports ---------- */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 className="h2" style={{ fontSize: 20 }}>{subjectPerson ? "Your earlier reports" : "Your reports"}</h2>

        {mine.length === 0 ? (
          <div className="card flat">
            <span className="muted" style={{ fontSize: 14 }}>
              You haven&apos;t reported anyone. You can report from any chat, profile or map pin.
            </span>
          </div>
        ) : (
          mine.map((r) => {
            const p = publicPerson(r.subjectId);
            return (
              <div key={r.id} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="row">
                  <strong className="h2" style={{ fontSize: 15 }}>
                    {p?.displayName ?? "A member"}
                  </strong>
                  <span className={r.status === "decided" ? "pill pill-safe" : "pill pill-warn"}>
                    {r.status === "received" ? "Received" : r.status === "under_review" ? "Under review" : "Decided"}
                  </span>
                </div>
                <span className="meta">{r.reason.replace(/_/g, " ")}</span>
                {r.outcome && <span style={{ fontSize: 14 }}>{r.outcome}</span>}
                {!r.conversationShared && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    You did not share the conversation, so nobody read it.
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {!subjectPerson && (
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Decisions come within 6 hours. The outcome is shown without private details about the other
          person.
        </p>
      )}
    </div>
  );
}
