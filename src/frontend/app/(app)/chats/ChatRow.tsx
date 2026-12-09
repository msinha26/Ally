"use client";

/* One row per conversation, collapsed (item 12).

   Every row carries exactly one status — Helped, Didn't help, or Awaiting
   your answer — and nothing else competes with it. Expanding shows the last
   message and, while the answer is still outstanding, the question that awards
   a Lantern (R-19).

   A frozen row has no way back into the conversation: answering ends it
   (item 13), and so do seven days of silence (item 14). */

import { useState } from "react";
import Link from "next/link";
import { Avatar } from "@/components/Trust";
import { OutcomeButtons } from "./OutcomeButtons";
import { VerifyBadge } from "@/components/VerifyBadge";

export type RowStatus = "helped" | "didnt_help" | "awaiting";

const STATUS: Record<RowStatus, { label: string; pill: string }> = {
  helped: { label: "Helped", pill: "pill pill-safe" },
  didnt_help: { label: "Didn't help", pill: "pill pill-neutral" },
  awaiting: { label: "Awaiting your answer", pill: "pill pill-warn" },
};

export function ChatRow({
  threadId, name, initials, verified, labels, requestSummary, lastMessage,
  status, frozen, closed, startedAgo, lastUsedAgo,
}: {
  threadId: string;
  name: string;
  initials: string;
  verified: boolean;
  labels: Array<{ code: string; text: string }>;
  requestSummary: string;
  lastMessage: string | null;
  status: RowStatus;
  frozen: boolean;
  closed: boolean;
  startedAgo: string;
  lastUsedAgo: string;
}) {
  const [open, setOpen] = useState(false);
  const s = STATUS[status];
  const firstName = name.split(" ")[0];

  return (
    <div
      className={open ? "card" : "card flat"}
      style={{
        display: "flex", flexDirection: "column", gap: 8,
        borderColor: open ? "var(--accent)" : "var(--border)",
        opacity: closed ? 0.6 : 1,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          display: "flex", gap: 12, alignItems: "flex-start", width: "100%",
          font: "inherit", textAlign: "left", background: "none", border: "none",
          padding: 0, minHeight: 48, cursor: "pointer", color: "var(--ink)",
        }}
      >
        <Avatar initials={initials} size={40} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="row" style={{ gap: 8 }}>
            <strong className="h2" style={{ fontSize: 15 }}>{name}</strong>
            {/* PM rule 2026-12-09, verbatim: "Verified profile icon - blue,
                unverified profile icon- gray. Place the icons next to the
                user's name": the badge rides beside the name on the closed
                row, so the state is visible before the row is opened. */}
            <VerifyBadge verified={verified} />
            <span className={s.pill}>{s.label}</span>
          </span>
          <span style={{ display: "block", fontSize: 12, color: "var(--accent-deep)", marginTop: 2 }}>
            {requestSummary}
          </span>
        </span>
        <span aria-hidden="true" style={{ color: "var(--ink-muted)", fontSize: 13 }}>
          {open ? "▾" : "▸"}
        </span>
      </button>

      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {labels.map((l) => (
              <span key={l.code} className="pill pill-neutral">{l.text}</span>
            ))}
          </span>

          {lastMessage && (
            <span className="meta">
              {lastMessage.length > 140 ? `${lastMessage.slice(0, 140)}…` : lastMessage}
            </span>
          )}

          <span className="muted" style={{ fontSize: 11 }}>
            Started {startedAgo} · last used {lastUsedAgo}
          </span>

          {frozen && !closed && (
            <span className="muted" style={{ fontSize: 12 }}>
              {status === "awaiting"
                ? "Frozen after seven days with no answer. Ask again and Ally starts a fresh conversation."
                : status === "helped"
                  ? `You said ${firstName} helped. They earned a Lantern, and this conversation is finished.`
                  : "You said this didn't help. No Lantern was given, and this conversation is finished."}
            </span>
          )}

          {closed ? (
            <span className="muted" style={{ fontSize: 12 }}>This conversation is closed.</span>
          ) : (
            /* A frozen thread is READ-ONLY, not unreachable: the advice in it
               is often the whole reason it existed. */
            <Link href={`/chats/${threadId}`} className="btn2" style={{ minHeight: 44 }}>
              {frozen ? "Read this conversation" : "Open this conversation"}
            </Link>
          )}

          {/* The only thing that awards a Lantern (R-19). */}
          {status === "awaiting" && !closed && (
            <OutcomeButtons threadId={threadId} name={firstName} />
          )}
        </div>
      )}
    </div>
  );
}
