/* The Create flow on the chat list: a mic-first question screen for finding
   company, with preferences (gender / interest hashtags / optional
   location). After Ask, the question is LOCKED — this same URL with ?req=
   shows it read-only, and the map of notified locals is one tap away. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser, requestById, searchAreaId } from "@/lib/store";
import * as areas from "@/lib/areas";
import { CreateChatForm } from "./CreateChatForm";

export const dynamic = "force-dynamic";

export default async function NewChatPage({
  searchParams,
}: {
  searchParams: Promise<{ req?: string }>;
}) {
  await requireUser();
  await areas.getAreas();
  const { req: reqId } = await searchParams;

  /* Locked view: the question was asked already, so it shows read-only. */
  if (reqId) {
    const req = requestById(reqId);
    if (!req) notFound();
    const area = areas.areaById(req.areaId ?? "");
    const prefs = req.prefs;
    return (
      <div className="wrap mid">
        <Link href="/chats" className="back">← Your questions</Link>
        <div className="page-head">
          <div>
            <h1 className="h1">Your question</h1>
            <p className="meta" style={{ margin: 0 }}>Locked once asked</p>
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <strong className="h2" style={{ fontSize: 15 }}>{req.questionText}</strong>
          {req.summary && (
            <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
              Ally summarized it for the locals as: “{req.summary}”
            </span>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            Asked of {area ? `locals of ${area.name}` : "locals in your city"}
            {prefs?.gender && prefs.gender !== "any" ? ` · ${prefs.gender}` : ""}
            {prefs && prefs.tags.length > 0 ? ` · ${prefs.tags.map((t) => `#${t}`).join(" ")}` : ""}
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            You can&apos;t change it here — changing it would mean asking everyone again.
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href={`/requests/${req.id}/people?from=chats`} className="btn" style={{ minHeight: 44 }}>
            See who was asked (map)
          </Link>
          <Link href="/chats" className="btn2" style={{ minHeight: 44 }}>Your questions</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap mid">
      <Link href="/chats" className="back">← Your questions</Link>
      <div className="page-head">
        <div>
          <h1 className="h1">Find company</h1>
          <p className="meta" style={{ margin: 0 }}>
            Speak or type what you&apos;re looking for — a grocery-shopping companion, a UPSC
            study buddy, advice on anything.
          </p>
        </div>
      </div>

      <CreateChatForm
        areas={areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
        defaultAreaId={searchAreaId()}
        ownInterests={currentUser().interests}
      />
    </div>
  );
}
