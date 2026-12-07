"use client";

import { useState } from "react";
import { addSlotAction } from "@/lib/actions";
import { SlotFields } from "./SlotFields";
import type { SlotWindow } from "@/lib/rules";

/** A slot is created only on the person's yes, with the day and time they
    choose. Ally never sets one on its own (R-25). */
export function AddSlot({
  placeId, title, existing, startOpen = false,
}: {
  placeId: string;
  title: string;
  existing: SlotWindow[];
  /** Opened already, when the person arrived here by pressing
      "+ Add to rhythm" on a pick card. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);

  if (!open) {
    return (
      <button type="button" className="btn2" onClick={() => setOpen(true)} style={{ justifyContent: "space-between" }}>
        <span>{title}</span>
        <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>Make it regular</span>
      </button>
    );
  }

  return (
    <form action={addSlotAction} style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
      <input type="hidden" name="placeId" value={placeId} />
      <input type="hidden" name="title" value={title} />
      <strong style={{ fontSize: 14, fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{title}</strong>

      <SlotFields existing={existing} />

      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="btn" style={{ flex: 1 }}>Add slot</button>
      </div>
    </form>
  );
}
