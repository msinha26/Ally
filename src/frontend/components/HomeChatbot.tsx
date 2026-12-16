"use client";

/* The home-page chatbot, in the rail where the history list used to be.
   Collapsed it is a single chat icon; opened it is a vertical chat. The
   person can cross it out (✕) to end the session — until then it stays.
   Text only: no images or multimedia. Every exchange is also a question in
   the Chats tab. */

import { useState } from "react";
import { chatbotAskAction, chatbotToggleAction } from "@/lib/actions";
import { MicButton } from "@/components/MicButton";
import { LANGUAGE_NOTICE } from "@/lib/chatbot";

interface Msg {
  id: string;
  role: "user" | "ally";
  text: string;
  sources?: Array<{ name: string; url: string }>;
  requestId?: string | null;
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
            title="Close — this ends the session"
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
            Ask anything about {city} — areas, cafés, errands. Answers come from today&apos;s public data, with the source linked.
          </span>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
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
          </div>
        ))}
      </div>

      {/* No Ask button: Enter sends, Shift+Enter makes a new line. The
          typing area is tall enough to read what you wrote. */}
      <form action={chatbotAskAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
        {/* The mic sits BELOW the textbox, never at its side; the transcript
            lands in the same box, editable. */}
        <div>
          <MicButton onTranscript={(t) => setQuestion((q) => (q ? `${q} ${t}` : t))} />
        </div>
      </form>
    </div>
  );
}
