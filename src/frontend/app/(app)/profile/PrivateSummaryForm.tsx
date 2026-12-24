"use client";

import { useState } from "react";
import { savePrivateSummaryAction } from "@/lib/actions";

/* The "How Ally sees you" card, as a client component so the Save button
   can answer one question: has anything been typed? PM 2026-12-16: "Save
   must only be visible if the user has edited anything in the textbox" -
   an untouched box shows no Save, so there is nothing to press by
   accident; the moment the text differs from what was loaded, Save
   appears. Editing back to the exact original hides it again. */
export function PrivateSummaryForm({ summary }: { summary: string }) {
  const [dirty, setDirty] = useState(false);

  return (
    <form action={savePrivateSummaryAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row">
        <strong className="h2">How Ally sees you</strong>
        <span className="pill pill-neutral">Private to you</span>
      </div>
      <textarea
        name="summaryPrivate"
        className="textarea"
        style={{ minHeight: 140, fontSize: 15, lineHeight: 1.6 }}
        defaultValue={summary}
        aria-label="How Ally sees you, editable"
        onInput={(e) => setDirty(e.currentTarget.value !== summary)}
      />
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span className="muted" style={{ fontSize: 12 }}>
          Type over anything that isn&apos;t you - the same way as the review screen. Nothing here
          is shown to anyone.
        </span>
        {dirty && (
          <button type="submit" className="btn2 btn-slim-dark" style={{ minWidth: 100, flex: "0 0 auto" }}>
            Save
          </button>
        )}
      </div>
    </form>
  );
}
