"use client";

/* A slot that is not a place (item 18).

   A rhythm is what you do every week, and not all of it is somewhere you go:
   "Call mom" on a Sunday evening is exactly the kind of thing that makes a
   week feel like yours. The store already allowed a slot with no place; there
   was simply no way to make one. */

import { useState } from "react";
import { addSlotAction } from "@/lib/actions";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function AddAnything() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        className="btn2"
        onClick={() => setOpen(true)}
        style={{ alignSelf: "flex-start", minHeight: 44 }}
      >
        Add anything to your rhythm
      </button>
    );
  }

  return (
    <form action={addSlotAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row">
        <strong className="h2" style={{ fontSize: 15 }}>Add anything to your rhythm</strong>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          style={{ border: "none", background: "none", fontSize: 18, minHeight: 44, minWidth: 44, cursor: "pointer", color: "var(--ink-muted)" }}
        >
          ×
        </button>
      </div>

      <label className="field">
        What is it?
        <input name="title" className="input" placeholder="Call mom" required />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          It does not have to be a place. A call, a walk, a class.
        </span>
      </label>

      <label className="field">
        Which day?
        <select name="weekday" className="select" defaultValue="0">
          {DAYS.map((d, i) => (
            <option key={d} value={i}>{d}</option>
          ))}
        </select>
      </label>

      <div style={{ display: "flex", gap: 10 }}>
        <label className="field" style={{ flex: 1 }}>
          From
          <input name="startTime" type="time" className="input" defaultValue="19:00" required />
        </label>
        <label className="field" style={{ flex: 1 }}>
          To
          <input name="endTime" type="time" className="input" defaultValue="19:30" required />
        </label>
      </div>

      <button type="submit" className="btn">Add it</button>

      <span className="muted" style={{ fontSize: 12 }}>
        You get a reminder before it. Nothing is written to your calendar unless you ask, each time.
      </span>
    </form>
  );
}
