/* The answer page inside the rhythm follow-up email ("Did you make it?").
   One tap marks the occurrence done or missed and lands on Reports, where
   the rhythm report is built from exactly these answers. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { rhythm } from "@/lib/store";
import { rhythmEmailAnswerAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function RhythmAskPage({
  searchParams,
}: {
  searchParams: Promise<{ slot?: string; date?: string }>;
}) {
  await requireUser();
  const { slot: slotId, date } = await searchParams;
  const slot = rhythm().find((s) => s.id === slotId);
  if (!slot || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Did you make it?</h1>
          <p className="meta" style={{ margin: 0 }}>
            {slot.title} · {slot.startTime}–{slot.endTime} · {date}
          </p>
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ fontSize: 15, lineHeight: 1.5 }}>
          Your rhythm had {slot.title} on {date}. Did you do it?
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <form action={rhythmEmailAnswerAction} style={{ flex: 1 }}>
            <input type="hidden" name="slotId" value={slot.id} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="outcome" value="done" />
            <button type="submit" className="btn" style={{ width: "100%", minHeight: 44 }}>Yes, I did it</button>
          </form>
          <form action={rhythmEmailAnswerAction} style={{ flex: 1 }}>
            <input type="hidden" name="slotId" value={slot.id} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="outcome" value="missed" />
            <button type="submit" className="btn2" style={{ width: "100%", minHeight: 44 }}>No, I missed it</button>
          </form>
        </div>
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          Your answer updates the rhythm report on Reports. An unanswered day counts as neither kept
          nor missed.
        </span>
      </div>

      <Link href="/rhythm" className="btn2" style={{ alignSelf: "flex-start", minHeight: 44 }}>
        Back to Rhythm
      </Link>
    </div>
  );
}
