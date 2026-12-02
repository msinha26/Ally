/* S8 — Ask, results (Journeys 2, 4, 9)

   The three mode chips are pre-selected from the question and switchable.
   "Ask locals anyway" is ALWAYS present, even on a good answer (R-10).

   Four states, each a distinct render: answered with picks, answered with a
   fact, not sure, and awaiting the person's go-ahead to notify locals. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isLiked, notifiedFor, requestById, seed, sourcesFor } from "@/lib/store";
import { PickCard, SourceLink } from "@/components/Trust";
import { NoLocals, NotSure } from "@/components/States";
import { ModeChips, AskLocalsForm } from "./Controls";

export default async function AskResultPage({
  params,
}: {
  params: Promise<{ requestId: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { requestId } = await params;
  const req = requestById(requestId);
  if (!req) notFound();

  const areaName = seed.areaById(req.areaId ?? "")?.name ?? "your area";
  const sources = sourcesFor(req.id);

  return (
    <div className="wrap">
      <Link href="/home" className="back">← Home</Link>
      <h1 className="h1">Ask</h1>

      <div className="cols-r">
        <div className="col">
          {/* the question, as the person asked it */}
          <div
            style={{
              alignSelf: "flex-end", maxWidth: 320, background: "var(--surface)",
              borderRadius: "18px 18px 4px 18px", padding: "12px 14px", fontSize: 15,
              boxShadow: "var(--shadow)", lineHeight: 1.45,
            }}
          >
            {req.questionText}
          </div>

          <ModeChips requestId={req.id} current={req.kind} />

          <div className="card flat" style={{ padding: "4px 14px", fontSize: 14 }}>
            <div className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
              <span>Where: {areaName}</span>
              <Link href={`/ask?area=${req.areaId}`} style={{ fontSize: 13 }}>Change</Link>
            </div>
            <div className="row" style={{ padding: "10px 0" }}>
              <span>
                Budget: {req.budgetMinor !== null ? `₹${(req.budgetMinor / 100).toFixed(0)}` : "no limit set"}
              </span>
              <Link href="/ask" style={{ fontSize: 13 }}>Change for this time</Link>
            </div>
          </div>

          {sources.length > 0 && (
            <div className="card flat" style={{ fontSize: 12, lineHeight: 1.6 }}>
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 13 }}>
                What Ally looked at
              </strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }} className="muted">
                {sources.map((s) => (
                  <li key={s.id}>{s.name} · fetched today</li>
                ))}
              </ul>
              <span className="muted" style={{ display: "block", marginTop: 6 }}>
                Anything Ally couldn&apos;t trace to one of these is removed before you see it.
              </span>
            </div>
          )}
        </div>

        <div className="col">
          {/* ---------- a practical answer ---------- */}
          {req.answer && (
            <>
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {req.answer.map((a, i) => (
                  <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{a.text}</p>
                    <SourceLink source={a.source} />
                  </div>
                ))}
              </div>
              <AskLocalsForm requestId={req.id} areaId={req.areaId} label="Ask locals anyway" />
            </>
          )}

          {/* ---------- ranked picks ---------- */}
          {req.picks.length > 0 && (
            <>
              <div className="row" style={{ fontSize: 12 }}>
                <span className="muted">Best fit first</span>
                <span className="muted">{req.picks.length} of what fits</span>
              </div>

              {req.picks.map((pk, i) => (
                <PickCard
                  key={pk.id}
                  pickId={pk.id}
                  liked={isLiked(pk.id)}
                  back={`/ask/${req.id}`}
                  href={`/picks/${pk.placeId}?from=${req.id}`}
                  name={pk.name}
                  distanceM={pk.distanceM}
                  travelTimeS={pk.travelTimeS}
                  reason={pk.reason}
                  source={pk.source}
                  safetyFlag={pk.safetyFlag}
                  unbacked={pk.unbacked}
                  saved={pk.saved}
                  primary={i === 0}
                />
              ))}

              <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                From maps data and what people here have said. Tap Source on any pick for where it came
                from and how confident Ally is.
              </p>

              {/* Questions about the list itself go to people, not back to the
                  model (item 8). */}

              {/* Always available, even when Ally answered well (R-10). */}
              <AskLocalsForm requestId={req.id} areaId={req.areaId} label="Ask locals anyway" />
            </>
          )}

          {/* ---------- already notifying: point at the map ----------
              Without this a request in flight renders an empty column, which
              tells the person nothing about the thing that is happening. */}
          {req.status === "notifying" && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <strong className="h2">
                {notifiedFor(req.id).length} {notifiedFor(req.id).length === 1 ? "person" : "people"}{" "}
                near {areaName} were notified
              </strong>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                They can see your question and that they appear on your map for it. You choose who to
                message, and they can message you first.
              </p>
              <Link href={`/requests/${req.id}/people`} className="btn">
                See them on the map
              </Link>
              <Link href="/chats" className="btn2">Open your chats</Link>
            </div>
          )}

          {/* ---------- no one fits ---------- */}
          {req.status === "no_match" && (
            <NoLocals
              areaName={areaName}
              housing={req.kind === "housing"}
              ownAnswerHref={req.picks.length > 0 ? undefined : undefined}
            />
          )}

          {/* ---------- not sure ---------- */}
          {req.status === "not_sure" && (
            <NotSure askLocalsHref={`/requests/${req.id}/people`} />
          )}

          {/* ---------- needs the person's go-ahead ---------- */}
          {req.status === "awaiting_consent" && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <strong className="h2">
                {req.needsLocalJudgement
                  ? "This one is better answered by people who live there"
                  : req.kind === "company"
                    ? "Ally will ask people who chose to be company"
                    : req.kind === "housing"
                      ? `Locals near ${areaName} can be asked`
                      : "Ally can ask locals near there"}
              </strong>

              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                {req.needsLocalJudgement
                  ? "Whether somewhere is safe, or actually good, is local judgement. Ally won't give you its own opinion on that, so it would rather put you in touch with people who know the area."
                  : req.kind === "company"
                    ? "Only people who chose to be company, in Bengaluru and within 20 km. Either of you can start the conversation."
                    : "They'll see your question and that they appear on your map for it. You choose who to message."}
              </p>

              <AskLocalsForm
                requestId={req.id}
                areaId={req.areaId}
                label={req.kind === "company" ? "See who's free on the map" : "Ask locals and see them on the map"}
                showAudience
                showBrokers={req.kind === "housing"}
                primary
              />

              <span className="muted" style={{ fontSize: 12 }}>
                Nobody is contacted until you tap this.
              </span>

              {req.kind === "housing" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, marginTop: 4 }}>
                  <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>Also try</strong>
                  <span className="muted">
                    Credible housing websites, as a backup. Ally never shows listings itself.
                  </span>
                  <a href="https://www.nobroker.in" target="_blank" rel="noreferrer">NoBroker</a>
                  <a href="https://housing.com" target="_blank" rel="noreferrer">Housing.com</a>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
