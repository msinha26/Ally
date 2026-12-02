/* S11 — Chats (Journeys 3, 9, 14, 16)

   Every row shows THE REQUEST it came from, because a conversation with a
   stranger is only legible with the question that produced it (PRD 7.2 S12).

   A collapsed row carries "Did this help you?" — the only thing that awards a
   Lantern (R-19). */

import Link from "next/link";
import { myThreads } from "@/lib/store";
import { Empty } from "@/components/States";
import { Avatar } from "@/components/Trust";
import { OutcomeButtons } from "./OutcomeButtons";

export default async function ChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { filter = "all" } = await searchParams;
  const all = myThreads();

  const threads = all.filter((t) => {
    if (filter === "asked_by_me") return t.thread.kind !== "group";
    if (filter === "for_me") return false; // Aarav is not a helper in this seed
    if (filter === "groups") return t.thread.kind === "group";
    return true;
  });

  const FILTERS = [
    { id: "all", label: "All" },
    { id: "asked_by_me", label: "Asked by me" },
    { id: "for_me", label: "Questions for me" },
    { id: "groups", label: "Groups" },
  ];

  return (
    <div className="wrap mid">
      <h1 className="h1">Chats</h1>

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
        threads.map(({ thread, person, requestSummary, lastMessage }) => (
          <div
            key={thread.id}
            className={thread.state === "open" ? "card" : "card flat"}
            style={{
              display: "flex", flexDirection: "column", gap: 8,
              borderColor: thread.state === "open" ? "var(--accent)" : "var(--border)",
              opacity: thread.state === "closed" ? 0.6 : 1,
            }}
          >
            <Link
              href={`/chats/${thread.id}`}
              style={{ textDecoration: "none", color: "var(--ink)", display: "flex", gap: 12, alignItems: "flex-start" }}
            >
              <Avatar initials={person.initials} size={40} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="row" style={{ gap: 8 }}>
                  <strong className="h2" style={{ fontSize: 15 }}>{person.displayName}</strong>
                  <span className={person.verified ? "pill pill-safe" : "pill pill-warn"}>
                    {person.verified ? "Verified" : "Unverified"}
                  </span>
                  {person.labels.map((l) => (
                    <span key={l.code} className="pill pill-neutral">{l.text}</span>
                  ))}
                </span>
                <span style={{ display: "block", fontSize: 12, color: "var(--accent-deep)", marginTop: 2 }}>
                  {requestSummary}
                </span>
                {lastMessage && (
                  <span className="meta" style={{ display: "block", marginTop: 4 }}>
                    {lastMessage.length > 70 ? `${lastMessage.slice(0, 70)}…` : lastMessage}
                  </span>
                )}
                {thread.state === "collapsed" && (
                  <span className="muted" style={{ display: "block", fontSize: 11, marginTop: 4 }}>
                    Started {short(thread.startedAt)} · last used {short(thread.lastUsedAt ?? thread.startedAt)} · collapsed
                  </span>
                )}
                {thread.state === "closed" && (
                  <span className="muted" style={{ display: "block", fontSize: 11, marginTop: 4 }}>
                    This conversation is closed.
                  </span>
                )}
              </span>
            </Link>

            {/* The outcome question appears on a collapsed thread, and a yes is
                the only thing that awards a Lantern. */}
            {thread.state === "collapsed" && !thread.outcome && (
              <OutcomeButtons threadId={thread.id} name={person.displayName.split(" ")[0]} />
            )}

            {thread.outcome && (
              <span className="muted" style={{ fontSize: 12 }}>
                {thread.outcome.helped
                  ? `You said ${person.displayName.split(" ")[0]} helped. They earned a Lantern.`
                  : "You said this didn't help. No Lantern was given."}
              </span>
            )}
          </div>
        ))
      )}

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        A conversation collapses when you leave it for another screen, so you can say whether it
        helped. If you leave the app with a chat open, it stays open.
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
