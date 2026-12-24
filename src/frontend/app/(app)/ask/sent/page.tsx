/* S8b - Ask confirmation (PM 2026-12-24): after a question is posted to
   locals (housing, company, ask-locals), the person lands here - an
   animated tick, "locals have been notified", and a link straight to My
   Queries, where the question appears on top with one pin per selected
   area, its posted date-time, and the reply thread with like/dislike. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import * as store from "@/lib/store";
import * as areas from "@/lib/areas";
import { stamp } from "@/lib/when";

export default async function AskSentPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  await requireUser();
  const { id } = await searchParams;
  const req = id ? store.requestById(id) : undefined;

  /* One pin's worth of label per selected area (multi-select ask, max 5). */
  const areaIds = req
    ? (req.areaIds && req.areaIds.length > 0 ? req.areaIds : req.areaId ? [req.areaId] : [])
    : [];
  const areaNames = areaIds
    .map((a) => areas.areaById(a)?.name)
    .filter((n): n is string => !!n);
  const where = areaNames.length === 0
    ? "your area"
    : areaNames.length === 1
      ? areaNames[0]
      : `${areaNames.slice(0, -1).join(", ")} and ${areaNames[areaNames.length - 1]}`;

  return (
    <div className="wrap mid" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 16, paddingTop: 48 }}>
      {/* The tick: circle draws, then the check draws (globals.css,
          .ally-tick). Respects reduced motion. */}
      <svg className="ally-tick" viewBox="0 0 56 56" role="img" aria-label="Posted">
        <circle className="ring" cx="26" cy="26" r="25" />
        <path className="check" d="M14 27l8 8 16-16" />
      </svg>

      <h1 className="h1" style={{ margin: 0 }}>Locals have been notified</h1>
      <p className="muted" style={{ fontSize: 14.5, lineHeight: 1.6, margin: 0, maxWidth: 420 }}>
        {req ? (
          <>
            Your question <strong style={{ color: "var(--ink)" }}>&ldquo;{req.questionText}&rdquo;</strong>{" "}
            went to locals in <strong style={{ color: "var(--ink)" }}>{where}</strong>
            {req.createdAt && <> · posted {stamp(req.createdAt)}</>}.
          </>
        ) : (
          <>Your question went to the locals of {where}.</>
        )}
        The moment anyone replies, it appears in My Queries.
      </p>

      {/* One pin per selected area. */}
      {areaNames.length > 0 && (
        <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          {areaNames.map((n) => (
            <span
              key={n}
              className="pill pill-neutral"
              style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12.5 }}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              {n}
            </span>
          ))}
        </span>
      )}

      <Link href={req ? `/chats#q-${req.id}` : "/chats"} className="btn" style={{ minHeight: 44, padding: "0 22px" }}>
        Go to My Queries →
      </Link>
    </div>
  );
}
