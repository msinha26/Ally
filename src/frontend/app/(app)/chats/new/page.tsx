/* The Create flow on the chat list: a mic-first question screen for finding
   company, with preferences (gender / interest hashtags / optional
   location). After Ask, the question is LOCKED - this same URL with ?req=
   shows it read-only, and the map of notified locals is one tap away. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { chatDraft, currentUser, requestById, searchAreaId } from "@/lib/store";
import { confirmChatAction } from "@/lib/actions";
import * as areas from "@/lib/areas";
import { CreateChatForm } from "./CreateChatForm";

export const dynamic = "force-dynamic";

export default async function NewChatPage({
  searchParams,
}: {
  searchParams: Promise<{ req?: string; draft?: string; error?: string; q?: string }>;
}) {
  await requireUser();
  await areas.getAreas();
  const { req: reqId, draft: draftId, error, q } = await searchParams;

  /* The agree step: Ally's AI summary of what the person is looking for
     (read with their location and personality). The map of notified locals
     is shown ONLY after "Yes, I agree". */
  if (draftId) {
    const draft = chatDraft();
    if (!draft || draft.id !== draftId) notFound();
    const area = areas.areaById(draft.prefs.areaId ?? searchAreaId());
    return (
      <div className="wrap mid">
        <Link href="/chats" className="back">← Your questions</Link>
        <div className="page-head">
          <div>
            <h1 className="h1">Is this what you&apos;re looking for?</h1>
            <p className="meta" style={{ margin: 0 }}>Ally read your question with your city and personality</p>
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="label" style={{ margin: 0 }}>Your question</span>
          <strong style={{ fontSize: 15, lineHeight: 1.5 }}>{draft.question}</strong>
          <span className="label" style={{ margin: 0 }}>Ally&apos;s summary</span>
          <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--accent-deep)" }}>“{draft.summary}”</span>
          <span className="muted" style={{ fontSize: 12 }}>
            Asked of {area ? `locals of ${area.name}` : "locals in your area"}
            {draft.prefs.gender ? ` · ${draft.prefs.gender}` : ""}
            {draft.prefs.tags.length > 0 ? ` · ${draft.prefs.tags.map((t) => `#${t}`).join(" ")}` : ""}
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <form action={confirmChatAction} style={{ flex: 1, minWidth: 160 }}>
            <input type="hidden" name="agree" value="1" />
            <button type="submit" className="btn" style={{ width: "100%", minHeight: 46 }}>Yes, I agree → map</button>
          </form>
          <form action={confirmChatAction} style={{ flex: 1, minWidth: 160 }}>
            <input type="hidden" name="agree" value="0" />
            <button type="submit" className="btn2" style={{ width: "100%", minHeight: 46 }}>No - let me rephrase</button>
          </form>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Nobody is contacted until you agree. On the map, the notified locals appear as red pins.
        </p>
      </div>
    );
  }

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
            You can&apos;t change it here - changing it would mean asking everyone again.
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
      {error === "dating" && (
        <div className="card flat" style={{ borderColor: "var(--danger-border)", fontSize: 13.5, lineHeight: 1.55 }}>
          Ally is <strong>not a dating platform</strong> - for finding a dating partner, please use a
          dating app. Find Company here is only for occasional company: errands, a gym partner, a
          foodie, someone to talk a topic through with. Repeated dating requests will get you
          barred from the platform.
        </div>
      )}
      {error === "notcompany" && (
        <div className="card flat" style={{ borderColor: "var(--warn-border, var(--border))", fontSize: 13.5, lineHeight: 1.55 }}>
          This question doesn&apos;t require company - Ally can answer it in the Home chat.
          Please revise your question to something you need company for - an errand, a gym
          partner, someone to talk a topic through with.
        </div>
      )}
      {error === "barred" && (
        <div className="card flat" style={{ borderColor: "var(--danger-border)", fontSize: 13.5, lineHeight: 1.55 }}>
          <strong>You are barred from posting.</strong> Repeated dating-related requests are not
          allowed on Ally - use a dating platform for that.
        </div>
      )}
      <div className="page-head">
        <div>
          <h1 className="h1">Find company</h1>
          <p className="meta" style={{ margin: 0 }}>
            Speak or type what you&apos;re looking for - a grocery-shopping companion, a UPSC
            study buddy, advice on anything.
          </p>
        </div>
      </div>

      <CreateChatForm
        initialQuestion={(q ?? "").slice(0, 400)}
        areas={areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
        defaultAreaId={searchAreaId()}
        ownInterests={currentUser().interests}
      />
    </div>
  );
}
