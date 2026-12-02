"use client";

import { useState } from "react";
import { addSlotAction } from "@/lib/actions";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A slot is created only on the person's yes, with the day and time they
    choose. Ally never sets one on its own (R-25). */
export function AddSlot({ placeId, title }: { placeId: string; title: string }) {
  const [open, setOpen] = useState(false);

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

      <label className="field">
        Which day?
        <select name="weekday" className="select" defaultValue="5">
          {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </select>
      </label>

      <div style={{ display: "flex", gap: 8 }}>
        <label className="field" style={{ flex: 1 }}>
          From
          <input name="startTime" type="time" className="input" defaultValue="16:00" />
        </label>
        <label className="field" style={{ flex: 1 }}>
          To
          <input name="endTime" type="time" className="input" defaultValue="18:00" />
        </label>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="btn" style={{ flex: 1 }}>Add slot</button>
      </div>
    </form>
  );
}
