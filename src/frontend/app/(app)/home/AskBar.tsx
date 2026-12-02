"use client";

/* The Ask bar. Sits at the top of Home, never in a tab of its own (PRD 7.1).
   Text or voice; the transcript is shown as editable text before it is sent. */

import { useState } from "react";
import { askAction } from "@/lib/actions";

const SUGGESTIONS = [
  "A quiet café to read, Saturday",
  "Is 4th Street safe at night?",
  "Where can I get a SIM card?",
  "Someone to go to a café with",
];

export function AskBar() {
  const [value, setValue] = useState("");
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <form
      action={async (fd) => { setBusy(true); await askAction(fd); setBusy(false); }}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <div
        style={{
          display: "flex", alignItems: "center", gap: 8, minHeight: 54,
          padding: "0 8px 0 18px", borderRadius: 999, background: "var(--surface)",
          border: "1px solid var(--border)", boxShadow: "var(--shadow)",
        }}
      >
        <label className="sr-only" htmlFor="ask-input">Ask Ally anything</label>
        <input
          id="ask-input"
          name="question"
          value={listening ? "Listening…" : value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ask anything, or tap the mic"
          autoComplete="off"
          style={{
            flex: 1, minWidth: 0, font: "inherit", fontSize: 16, border: "none",
            outline: "none", background: "transparent", color: "var(--ink)", minHeight: 44,
          }}
        />

        <button
          type="button"
          aria-label="Speak your question"
          onClick={() => {
            if (listening) return;
            setListening(true);
            setTimeout(() => {
              setListening(false);
              setValue("A quiet café to read, Saturday");
            }, 900);
          }}
          style={{
            width: 44, height: 44, border: "none", background: "none",
            cursor: "pointer", fontSize: 18, color: "var(--accent-ink)",
          }}
        >
          🎙
        </button>

        <button
          type="submit"
          className="btn"
          disabled={busy || value.trim() === ""}
          style={{ minHeight: 40, borderRadius: 999, padding: "0 16px", fontSize: 14 }}
        >
          {busy ? "…" : "Ask"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="chip" onClick={() => setValue(s)} style={{ minHeight: 34, fontSize: 12 }}>
            {s}
          </button>
        ))}
      </div>
    </form>
  );
}
