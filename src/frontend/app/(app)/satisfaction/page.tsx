/* The satisfaction rating page - the link inside the day-30/60/90 check-in
   email opens here. The person taps 1 to 5, the score is captured against
   that day, and the latest rating is shown as the satisfaction score on
   the Reports tab. The WhatsApp variant of the check-in is not built yet. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { satisfactionView } from "@/lib/store";
import { SatisfactionForm } from "./SatisfactionForm";

export const dynamic = "force-dynamic";

export default async function SatisfactionPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  await requireUser();
  const { day } = await searchParams;
  const dayIndex = ([30, 60, 90] as const).find((d) => String(d) === day) ?? 30;

  const sat = satisfactionView();
  const thisDay = sat.scoreForDay(dayIndex);

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Rate Ally</h1>
          <p className="meta" style={{ margin: 0 }}>
            From your check-in email · day {dayIndex}
          </p>
        </div>
      </div>

      <SatisfactionForm dayIndex={dayIndex} score={thisDay} />

      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        An email like this goes out at day 30, 60 and 90 after you arrive. Your latest rating is your
        satisfaction score on <Link href="/reports">Reports</Link>.
      </p>
      <Link href="/reports" className="btn2" style={{ alignSelf: "flex-start", minHeight: 44 }}>
        Back to Reports
      </Link>
    </div>
  );
}
