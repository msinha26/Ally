/* S11 — Chats (Journeys 3, 9, 14, 16)

   Every row shows THE REQUEST it came from, because a conversation with a
   stranger is only legible with the question that produced it (PRD 7.2 S12).

   Every row is COLLAPSED and carries exactly one status: Helped, Didn't help,
   or Awaiting your answer (item 12). Expanding offers "Did this help you?",
   the only thing that awards a Lantern (R-19). Answering freezes the thread
   (item 13); so does a week of silence (item 14). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { myThreads } from "@/lib/store";
import { Empty } from "@/components/States";
import { ChatRow } from "./ChatRow";

export default async function ChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { filter = "all" } = await searchParams;
  const all = myThreads();

  const threads = all.filter((t) => {
    if (filter === "asked_by_me") return t.thread.kind !== "group";
    if (filter === "for_me") return false; // the demo account is not a helper in this seed
    return true;
  });

  /* No Groups tab. Group threads are not something this build creates, so the
     tab was a filter with nothing behind it. */
  const FILTERS = [
    { id: "all", label: "All" },
    { id: "asked_by_me", label: "Asked by me" },
    { id: "for_me", label: "Questions for me" },
  ];

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Chats</h1>
          <p className="meta" style={{ margin: 0 }}>
            {threads.length === 0
              ? "Conversations with locals appear here"
              : `${threads.length} ${threads.length === 1 ? "conversation" : "conversations"}`}
          </p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={`/chats?filter=${f.id}`}
            className={filter === f.id ? "chip chip-on" : "chip"}
          >
            {f.label}
          </Link>
        ))}
      </div>

      {threads.length === 0 ? (
        <Empty
          title="Your conversations with locals appear here"
          body={
            filter === "for_me"
              ? "When you offer to help, questions near you will show up here."
              : "Ask something, and the people Ally notifies will show up here."
          }
          action={{ label: "Ask Ally", href: "/home" }}
        />
      ) : (
        threads.map(({ thread, person, requestSummary, lastMessage, status, frozen }) => (
          <ChatRow
            key={thread.id}
            threadId={thread.id}
            name={person.displayName}
            initials={person.initials}
            verified={person.verified}
            labels={person.labels}
            requestSummary={requestSummary}
            lastMessage={lastMessage}
            status={status}
            frozen={frozen}
            closed={thread.state === "closed"}
            startedAgo={short(thread.startedAt)}
            lastUsedAgo={short(thread.lastUsedAt ?? thread.startedAt)}
          />
        ))
      )}

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Say whether a conversation helped and it finishes: a yes gives that person a Lantern, and
        either answer closes the thread. One that goes seven days without an answer closes itself.
        Asking again always starts a fresh conversation.
      </p>
    </div>
  );
}

function short(iso: string): string {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  return `${d} days ago`;
}
