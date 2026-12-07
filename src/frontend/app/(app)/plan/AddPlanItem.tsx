"use client";

/* Adding your own step, out of the way until you want it.
 *
 * PM 2026-12-07: "we don't need to have an already available text box. We
 * can just add those sections, add another ... Whenever the user clicks
 * that, the text box can appear."
 *
 * The form was permanently open at the foot of the plan, so an empty box
 * and a dropdown sat under the last real step as though they were part of
 * it. Collapsed to one control now, and opened on a click.
 *
 * ON THE "show it before" DROPDOWN: the PM is right that it does not
 * scale — "if there are 10 lines, 10 items, and if the user wants to
 * place it at the 9th or the 6th spot, how would the user be able to do
 * it?" — and asked for drag and drop instead, to be picked up later. It
 * is kept until then, because with it removed and nothing in its place
 * there would be no way to position an item at all; a list that can only
 * append is worse than a clumsy chooser.
 */

import { useState } from "react";
import { planAddCustomAction } from "@/lib/actions";

export function AddPlanItem({ steps }: { steps: Array<{ id: string; title: string }> }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        className="btn2"
        onClick={() => setOpen(true)}
        style={{ alignSelf: "flex-start", minHeight: 44 }}
      >
        {steps.length === 0 ? "Add an item" : "Add another item"}
      </button>
    );
  }

  return (
    <form action={planAddCustomAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong className="h2">Add your own item</strong>
      <input
        name="title" placeholder="e.g. Find a dance class nearby"
        required maxLength={80} autoFocus
        style={{ fontSize: 14, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)" }}
      />

      {/* A date is OPTIONAL and is the person's own (PM 2026-12-07: "User
          can use a calendar next to it and say, okay, I want to specify
          that by this date I should be done"). Ally never sets one and
          never nags about one. */}
      <label style={{ fontSize: 13, color: "var(--ink-muted)" }}>
        Done by (optional)
        <input
          name="targetDate" type="date"
          style={{ display: "block", width: "100%", marginTop: 6, fontSize: 14, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)" }}
        />
      </label>

      <label style={{ fontSize: 13, color: "var(--ink-muted)" }}>
        Show it before
        <select
          name="beforeStepId"
          style={{ display: "block", width: "100%", marginTop: 6, fontSize: 14, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)" }}
        >
          <option value="">The end of the plan</option>
          {steps.map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
      </label>

      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="btn" style={{ flex: 1.4, minHeight: 40, fontSize: 13 }}>Add to my plan</button>
      </div>
    </form>
  );
}
