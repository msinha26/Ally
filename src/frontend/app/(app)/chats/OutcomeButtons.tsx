"use client";

import { outcomeAction } from "@/lib/actions";

/** "Did this help you?" — the sole gate on Lanterns (R-19). A yes awards one,
    once per thread. Replying alone earns none, and no answer is not a yes. */
export function OutcomeButtons({ threadId, name }: { threadId: string; name: string }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ fontSize: 13 }}>Did {name} help you?</span>
      <form action={outcomeAction}>
        <input type="hidden" name="threadId" value={threadId} />
        <input type="hidden" name="helped" value="yes" />
        <button type="submit" className="chip chip-on" style={{ minHeight: 36 }}>Yes</button>
      </form>
      <form action={outcomeAction}>
        <input type="hidden" name="threadId" value={threadId} />
        <input type="hidden" name="helped" value="no" />
        <button type="submit" className="chip" style={{ minHeight: 36 }}>No</button>
      </form>
    </div>
  );
}
