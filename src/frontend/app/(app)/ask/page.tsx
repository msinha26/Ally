/* S8 — Ask, entry form.

   Reached from Home, or from the Plan screen’s "Ask locals instead".
   Once a question exists it gets its own URL at /ask/[requestId], because a
   request is the spine of the product and everything else hangs off its id. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { askAction } from "@/lib/actions";
import { profile, searchAreaId } from "@/lib/store";
import * as areas from "@/lib/areas";

export default async function AskEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; area?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  await areas.getAreas();

  const { mode, area } = await searchParams;
  const p = profile();

  const heading =
    mode === "company" ? "Find company"
    : mode === "housing" ? "Find a place"
    : mode === "ask_locals" ? "Ask the locals"
    : "Ask Ally";

  const placeholder =
    mode === "company" ? "Someone to go to a café with on Saturday"
    : mode === "housing" ? "A 1 BHK near my office, furnished, up to ₹25,000"
    : mode === "ask_locals" ? "Is 4th Street safe at night?"
    : "Find a place, sort an errand, or build your routine";

  return (
    <div className="wrap mid">
      <Link href="/home" className="back">← Home</Link>
      <h1 className="h1">{heading}</h1>

      <form action={askAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <input type="hidden" name="mode" value={mode ?? ""} />

        <label className="field">
          What do you want?
          <textarea name="question" className="textarea" placeholder={placeholder} required />
        </label>

        <label className="field">
          Where should Ally look?
          {/* The person's chosen area — the one Home curates for — is
              what the question is about. Never a hard-coded default. */}
          <select name="areaId" className="select" defaultValue={area ?? searchAreaId()}>
            {areas.areasSnapshot().map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </label>

        <label className="field">
          Budget for this time
          <input
            name="budgetMinor"
            className="input"
            type="number"
            inputMode="numeric"
            defaultValue={p.budgetDefaultMinor ?? ""}
            step={1000}
          />
          <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
            In paise. Your usual is ₹{((p.budgetDefaultMinor ?? 0) / 100).toFixed(0)}. A change here
            applies to this request only.
          </span>
        </label>

        {(mode === "company" || mode === "ask_locals" || mode === "housing") && (
          <label className="field">
            Who would you like to hear from?
            <select name="audience" className="select" defaultValue="anyone">
              <option value="anyone">Anyone</option>
              <option value="women_only">Women only</option>
            </select>
          </label>
        )}

        {mode === "housing" && (
          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" name="includeBrokers" style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
            Talk to brokers too (always labelled)
          </label>
        )}

        <button type="submit" className="btn">Ask</button>
      </form>

      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Ally answers from maps data and checked city content, and names its source every time. When a
        question needs local judgement, such as whether somewhere is safe, it doesn&apos;t answer at
        all: it offers you people who live there.
      </p>
    </div>
  );
}
