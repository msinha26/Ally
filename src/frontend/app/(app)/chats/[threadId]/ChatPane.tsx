"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { blockAction, collapseThreadAction, sendMessageAction } from "@/lib/actions";
import type { PublicPersonView } from "@/components/Trust";

interface Msg {
  id: string;
  mine: boolean;
  body: string;
  status: "pending" | "sent" | "blocked";
  blockReason: string | null;
}

export function ChatPane({
  threadId, person, pinnedQuestion, messages, header, closed, frozen, frozenReason, requestId,
}: {
  threadId: string;
  person: PublicPersonView;
  pinnedQuestion: string | null;
  /** The ask this chat belongs to, when it belongs to one — the way back to
      the people screen the conversation was started from. */
  requestId: string | null;
  messages: Msg[];
  header: React.ReactNode;
  closed: boolean;
  /** Answered, or seven days silent. Either way nothing more can be sent. */
  frozen: boolean;
  frozenReason: string | null;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();
  const readOnly = closed || frozen;
  const firstName = person.displayName.split(" ")[0];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  /**
   * The thread collapses when the person leaves it FOR ANOTHER SCREEN IN ALLY.
   * Not on backgrounding the app, not on closing the tab, not on an idle timer:
   * "if they leave the app with the chat open, it is still open when they come
   * back" (PRD Journey 3 step 10). So the trigger is an in-app route change,
   * which is exactly what this cleanup is.
   */
  useEffect(() => {
    const path = pathname;
    if (readOnly) return;
    return () => {
      if (path.startsWith(`/chats/${threadId}`)) {
        void collapseThreadAction(threadId);
      }
    };
  }, [pathname, threadId, readOnly]);

  const lastBlocked = [...messages].reverse().find((m) => m.status === "blocked");

  return (
    <div
      className="card"
      style={{
        padding: 0, height: "min(760px, calc(100vh - 140px))", display: "flex",
        flexDirection: "column", overflow: "hidden", position: "relative", background: "var(--bg-to)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px 10px", background: "rgba(255,255,255,0.65)" }}>
        {header}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Chat menu"
          aria-expanded={menuOpen}
          style={{ width: 44, height: 44, border: "none", background: "none", cursor: "pointer", color: "var(--accent-ink)", fontSize: 20 }}
        >
          ⋯
        </button>
      </div>

      {/* Three options, and only three (item 11). "I'm in danger" is not among
          them: nobody is in danger mid-chat, and Emergency is still one tap
          away from the main menu, every map pin and every profile. The
          narrowing of R-27 is recorded in docs/product/changelog.md. */}
      {menuOpen && (
        <div
          style={{
            position: "absolute", right: 16, top: 68, width: 230, background: "var(--surface)",
            border: "1px solid var(--border)", borderRadius: 16, boxShadow: "var(--shadow-pop)",
            padding: 6, display: "flex", flexDirection: "column", zIndex: 3,
          }}
        >
          <button
            type="button"
            disabled={readOnly}
            onClick={() => { setMenuOpen(false); composerRef.current?.focus(); }}
            style={{
              font: "inherit", textAlign: "left", fontSize: 14, minHeight: 44, padding: "0 12px",
              border: "none", background: "none", cursor: readOnly ? "default" : "pointer",
              color: readOnly ? "var(--ink-muted)" : "var(--ink)", width: "100%",
            }}
          >
            Chat with {firstName}
          </button>
          <Link
            href={`/me/reports?subject=${person.id}&thread=${threadId}`}
            onClick={() => setMenuOpen(false)}
            style={{ display: "flex", alignItems: "center", fontSize: 14, minHeight: 44, padding: "0 12px", color: "var(--ink)", textDecoration: "none" }}
          >
            Report profile
          </Link>
          <form action={blockAction}>
            <input type="hidden" name="userId" value={person.id} />
            <input type="hidden" name="back" value={`/chats/${threadId}`} />
            <button
              type="submit"
              style={{ font: "inherit", textAlign: "left", fontSize: 14, minHeight: 44, padding: "0 12px", border: "none", background: "none", color: "var(--ink)", cursor: "pointer", width: "100%" }}
            >
              Block
            </button>
          </form>
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        {/* The request stays pinned at the top (PRD 7.2 S12). */}
        {(pinnedQuestion || requestId) && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "10px 12px", fontSize: 13 }}>
            <span className="muted">Your question</span>
            {pinnedQuestion && <strong style={{ display: "block", fontSize: 14 }}>{pinnedQuestion}</strong>}
            {/* The way back to the people screen. A chat opened from a request
                used to be a dead end: no header back link on desktop, no
                Requests entry in the nav, so starting a chat with a second
                person meant retyping a URL. One link, same screen, no new
                chrome (item 10: pin -> profile -> chat, both directions). */}
            {requestId && (
              <Link
                href={`/requests/${requestId}/people`}
                style={{ display: "inline-block", marginTop: 6, fontSize: 13, color: "var(--accent-deep)" }}
              >
                ← Everyone who replied to this ask
              </Link>
            )}
          </div>
        )}

        <div style={{ alignSelf: "center", fontSize: 12, padding: "6px 12px", borderRadius: 999, background: "var(--neutral-bg)", color: "var(--ink-muted)", textAlign: "center" }}>
          Numbers are hidden. Share yours only if you want to.
        </div>

        {messages
          .filter((m) => m.status !== "blocked")
          .map((m) => (
            <div key={m.id} className={m.mine ? "bubble bubble-me" : "bubble bubble-them"}>
              {m.body}
            </div>
          ))}

        {/* A blocked message is visible to its sender alone, and never reaches
            the other person (R-28). */}
        {lastBlocked && (
          <div role="alert" className="notice notice-danger">
            <strong>You can&apos;t send this on Ally.</strong>
            <span style={{ display: "block", marginTop: 4 }}>{lastBlocked.blockReason}</span>
            <span style={{ display: "block", marginTop: 4, opacity: 0.85 }}>
              It wasn&apos;t delivered. A second blocked message puts the account under review.
            </span>
          </div>
        )}

        {closed && (
          <div className="notice notice-info">This conversation is closed.</div>
        )}

        {frozen && !closed && (
          <div className="notice notice-info">
            {frozenReason ?? "This conversation is frozen."}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {!readOnly && (
        <form
          action={async (fd) => { setDraft(""); await sendMessageAction(fd); }}
          style={{ display: "flex", gap: 8, padding: "10px 16px 16px", background: "var(--surface)", borderTop: "1px solid var(--border)" }}
        >
          <input type="hidden" name="threadId" value={threadId} />
          <label className="sr-only" htmlFor="chat-body">Message</label>
          <input
            ref={composerRef}
            id="chat-body"
            name="body"
            className="input"
            style={{ borderRadius: 999 }}
            placeholder="Message"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="btn" style={{ borderRadius: 999, padding: "0 18px", minHeight: 44 }} disabled={draft.trim() === ""}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}
