"use client";

/* The home-page chatbot, in the rail where the history list used to be.
   Collapsed it is a single chat icon; opened it is a vertical chat. The
   person can cross it out (✕) to end the session - until then it stays.
   Text only: no images or multimedia. Every exchange is also a question in
   the Chats tab. */

import { useState } from "react";
import { chatbotAskAction, chatbotFeedbackAction, chatbotToggleAction } from "@/lib/actions";
import { LANGUAGE_NOTICE } from "@/lib/chatbot";

interface Msg {
  id: string;
  role: "user" | "ally";
  text: string;
  sources?: Array<{ name: string; url: string }>;
  requestId?: string | null;
  vote?: "like" | "dislike" | null;
}

/* Thumbs up/down below ALLY's response, looking exactly like the curation
   thumbs (border-only; the glyph fills when pressed). PM 2026-12-16: they
   appear only on hover over the response; once clicked, only the clicked
   thumb remains and the vote is LOCKED - it can never be changed or undone. */
function ChatbotVote({ messageId, vote }: { messageId: string; vote: "like" | "dislike" | null }) {
  const baseBtn = {
    font: "inherit" as const, minHeight: 22, minWidth: 26, padding: "2px 0",
    display: "inline-flex" as const, alignItems: "center", justifyContent: "center",
    borderRadius: 999, background: "transparent",
  };
  const ThumbIcon = ({ down, filled }: { down?: boolean; filled?: boolean }) => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {down ? (
        <>
          <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z" />
          <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
        </>
      ) : (
        <>
          <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z" />
          <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
        </>
      )}
    </svg>
  );
  /* Voted: only the voted thumb stays, filled, and locked (no form, no toggle). */
  if (vote) {
    return (
      <span className="hover-reveal is-answered" style={{ display: "inline-flex", marginTop: 10 }}>
        <span
          aria-label={vote === "like" ? "You liked this answer" : "You disliked this answer"}
          title={vote === "like" ? "Liked" : "Not helpful"}
          style={{
            ...baseBtn,
            border: `1px solid ${vote === "like" ? "var(--lantern-ink)" : "var(--danger)"}`,
            color: vote === "like" ? "var(--lantern-ink)" : "var(--danger)",
            cursor: "default",
          }}
        >
          <ThumbIcon down={vote === "dislike"} filled />
        </span>
      </span>
    );
  }
  return (
    <span className="hover-reveal" style={{ display: "inline-flex", gap: 8, marginTop: 10 }}>
      <form action={chatbotFeedbackAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="messageId" value={messageId} />
        <input type="hidden" name="action" value="like" />
        <button
          type="submit"
          aria-label="Like this answer"
          title="Like"
          style={{ ...baseBtn, border: "1px solid var(--border)", color: "var(--ink-muted)", cursor: "pointer" }}
        >
          <ThumbIcon />
        </button>
      </form>
      <form action={chatbotFeedbackAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="messageId" value={messageId} />
        <input type="hidden" name="action" value="dislike" />
        <button
          type="submit"
          aria-label="Dislike this answer"
          title="Not helpful"
          style={{ ...baseBtn, border: "1px solid var(--border)", color: "var(--ink-muted)", cursor: "pointer" }}
        >
          <ThumbIcon down />
        </button>
      </form>
    </span>
  );
}

export function HomeChatbot({
  city,
  open,
  messages,
}: {
  city: string;
  open: boolean;
  messages: Msg[];
}) {
  const [question, setQuestion] = useState("");
  if (!open) {
    return (
      <form action={chatbotToggleAction}>
        <input type="hidden" name="open" value="1" />
        <button
          type="submit"
          className="card flat"
          aria-label={`Chat with Ally about ${city}`}
          title={`Ask Ally about ${city}`}
          style={{
            display: "flex", alignItems: "center", gap: 10, width: "100%",
            cursor: "pointer", font: "inherit", textAlign: "left",
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 20 }}>💬</span>
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <strong className="h2" style={{ fontSize: 15 }}>Ask Ally about {city}</strong>
            <span className="muted" style={{ fontSize: 12 }}>City questions, answered with sources</span>
          </span>
        </button>
      </form>
    );
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row" style={{ alignItems: "baseline" }}>
        <strong className="h2" style={{ fontSize: 15 }}>Ask Ally about {city}</strong>
        <form action={chatbotToggleAction} style={{ marginLeft: "auto" }}>
          <input type="hidden" name="open" value="0" />
          <button
            type="submit"
            aria-label="Close the chat"
            title="Close - this ends the session"
            style={{
              border: "none", background: "none", cursor: "pointer", fontSize: 16,
              color: "var(--ink-muted)", minWidth: 34, minHeight: 34,
            }}
          >
            ✕
          </button>
        </form>
      </div>

      <span className="muted" style={{ fontSize: 11.5, lineHeight: 1.5 }}>{LANGUAGE_NOTICE}</span>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflowY: "auto" }}>
        {messages.length === 0 && (
          <span className="muted" style={{ fontSize: 13 }}>
            Ask anything about {city} - areas, cafés, errands. Answers come from today&apos;s public data, with the source linked.
          </span>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={m.role === "ally" ? "hover-host" : undefined}
            style={{
              alignSelf: m.role === "user" ? "flex-end" : "flex-start",
              maxWidth: "88%",
              background: m.role === "user" ? "var(--accent-soft)" : "var(--bg, #f6f6f7)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "8px 10px",
              fontSize: 13.5,
              lineHeight: 1.5,
              whiteSpace: "pre-wrap",
            }}
          >
            {m.text}
            {m.sources && m.sources.length > 0 && (
              <span style={{ display: "block", marginTop: 4, fontSize: 11.5 }}>
                {m.sources.map((s) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>
                    Source: {s.name}
                  </a>
                ))}
              </span>
            )}
            {/* PM 2026-12-16: thumbs below ALLY's response only, revealed on
                hover; once voted, only the voted thumb remains, locked. */}
            {m.role === "ally" && <ChatbotVote messageId={m.id} vote={m.vote ?? null} />}
          </div>
        ))}
      </div>

      {/* No Ask button: Enter sends, Shift+Enter makes a new line. The
          typing area is tall enough to read what you wrote. */}
      {/* PM 2026-12-17: once a question is sent and answered, the textbox is
          cleared - the question already lives in the chat above. */}
      <form
        action={chatbotAskAction}
        onSubmit={() => setQuestion("")}
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <textarea
          name="question"
          className="textarea"
          rows={5}
          required
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={`e.g. Which area of ${city} is best for a young professional?`}
          style={{ resize: "vertical", minHeight: 110 }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {/* PM 2026-12-16: the home-page chat is TEXT ONLY - no mic, no speak
            option here (the mic stays on onboarding and /chats/new). */}
      </form>
    </div>
  );
}
