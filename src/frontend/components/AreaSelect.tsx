"use client";

/* The search area (item 5).

   The old "near HSR Layout" label was a statement about where the picks came
   from that the person could not act on. This is the same line, made into the
   control: choosing an area re-measures Curated for you and Essentials, and
   becomes the area the next question searches. */

import { useRef } from "react";
import { setSearchAreaAction } from "@/lib/actions";

export function AreaSelect({
  areas, current, homeAreaId,
}: {
  areas: Array<{ id: string; name: string }>;
  current: string;
  homeAreaId: string | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={setSearchAreaAction} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <label className="sr-only" htmlFor="search-area">Where should Ally look?</label>
      <select
        id="search-area"
        name="areaId"
        className="select"
        defaultValue={current}
        onChange={() => formRef.current?.requestSubmit()}
        style={{
          minHeight: 36, padding: "0 26px 0 8px", fontSize: 12, borderRadius: 999,
          color: "var(--accent-deep)", borderColor: "var(--border)", background: "var(--surface)",
          width: "auto",
        }}
      >
        {homeAreaId && <option value="home">Use my home area</option>}
        {areas.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
      {/* Works without JavaScript too. */}
      <noscript>
        <button type="submit" className="chip" style={{ minHeight: 36 }}>Change</button>
      </noscript>
    </form>
  );
}
