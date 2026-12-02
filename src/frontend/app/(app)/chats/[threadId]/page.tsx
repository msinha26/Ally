/* S12 — Chat (Journeys 3, 9, 14, 15, 16)

   On a phone this is its own screen. Above 860px the chat list sits beside the
   open chat, because "a phone is too small for both" (PRD 7.1).

   The request stays pinned at the top, numbers are hidden, and a blocked
   message never reaches the other person. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser, messagesIn, myThreads, publicPerson, requestById, threadById } from "@/lib/store";
import { threadStatus } from "@/lib/rules";
import { Avatar } from "@/components/Trust";
import { ChatPane } from "./ChatPane";

export default async function ChatPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { threadId } = await params;
  const thread = threadById(threadId);
  const me = currentUser();
  if (!thread || !thread.participantIds.includes(me.id)) notFound();

  const otherId = thread.participantIds.find((p) => p !== me.id)!;
  const person = publicPerson(otherId)!;
  const req = thread.requestId ? requestById(thread.requestId) : undefined;
  const msgs = messagesIn(threadId);
  const list = myThreads();
  const status = threadStatus(thread);
  const frozen = thread.state === "frozen";
  const frozenReason = !frozen
    ? null
    : status === "awaiting"
      ? "This conversation froze after seven days with no answer. Ask again and Ally starts a fresh one."
      : status === "helped"
        ? "You said this helped, so the conversation is finished. Ask again and Ally starts a fresh one."
        : "You said this didn't help, so the conversation is finished. Ask again and Ally starts a fresh one.";

  return (
    <div className="wrap">
      <div className="cols-r">
        {/* The list, laptop and tablet only. */}
        <div className="col hide-sm">
          <h1 className="h1">Chats</h1>
          {list.map(({ thread: t, person: p, requestSummary }) => (
            <Link
              key={t.id}
              href={`/chats/${t.id}`}
              className={t.id === threadId ? "card" : "card flat"}
              style={{
                textDecoration: "none", color: "var(--ink)",
                borderColor: t.id === threadId ? "var(--accent)" : "var(--border)",
              }}
            >
              <strong className="h2" style={{ fontSize: 15 }}>{p.displayName}</strong>
              <span
                style={{
                  display: "block", fontSize: 12, marginTop: 2,
                  color: t.id === threadId ? "var(--accent-deep)" : "var(--ink-muted)",
                }}
              >
                {requestSummary}
                {t.state === "frozen" && " · finished"}
              </span>
            </Link>
          ))}
        </div>

        <ChatPane
          threadId={threadId}
          closed={thread.state === "closed"}
          frozen={frozen}
          frozenReason={frozenReason}
          person={person}
          pinnedQuestion={req?.questionText ?? null}
          messages={msgs.map((m) => ({
            id: m.id,
            mine: m.senderId === me.id,
            body: m.body,
            status: m.status,
            blockReason: m.blockReason,
          }))}
          header={
            <>
              <Link href="/chats" aria-label="Back to Chats" className="show-sm" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", textDecoration: "none", fontSize: 18 }}>
                ←
              </Link>
              <Avatar initials={person.initials} size={38} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 16 }}>
                  {person.displayName}
                </strong>{" "}
                <span className={person.verified ? "pill pill-safe" : "pill pill-warn"}>
                  {person.verified ? "Verified" : "Unverified"}
                </span>
                {person.labels.map((l) => (
                  <span key={l.code} className="pill pill-neutral" style={{ marginLeft: 4 }}>{l.text}</span>
                ))}
                <span style={{ display: "block", fontSize: 12 }} className="muted">
                  {person.areaName} · {person.lanterns} Lanterns
                </span>
              </div>
            </>
          }
        />
      </div>
    </div>
  );
}
