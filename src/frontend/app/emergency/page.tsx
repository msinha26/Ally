/* S17 - Emergency (R-27, Journey 11, item 26)

   Renamed from "I'm in danger": the screen is what you reach for in an
   emergency, and the old name made it read as a confession rather than a
   button.

   The highest-stakes screen and the simplest. Constraints that are unusual and
   deliberate:

     - OUTSIDE the tab shell, so it carries no chrome and no navigation cost
     - statically rendered, so it needs NO network round trip to appear
     - exempt from the consent gate: anyone, any state, instantly
     - Ally RECORDS NOTHING from this screen unless a report is also filed
       (PRD Journey 11). A person in danger is not a telemetry event.

   The numbers are build-time constants, not fetched.

   "Block someone" is NOT here (item 26): blocking is something you do to a
   person, from their chat or their profile, and this screen has no person in
   it. Reporting stays, because a report is how a moderator ever learns
   anything happened. */

import Link from "next/link";

export const dynamic = "force-static";

const EMERGENCY = "112";
const TELE_MANAS = "14416";

export default function DangerPage() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-to)", display: "flex", flexDirection: "column" }}>
      <main className="main" style={{ flex: 1 }}>
        <div className="wrap narrow" style={{ gap: 16 }}>
          <Link href="/home" className="back">← Back to Ally</Link>

          <h1 className="h1" style={{ fontSize: 28, color: "var(--danger-ink)" }}>Emergency</h1>

          <a
            href={`tel:${EMERGENCY}`}
            className="btn"
            style={{
              /* PM 2026-12-28: the one hard-coded text colour left in any
                   component. --accent-ink is the same white, named. */
                background: "var(--danger)", color: "var(--accent-ink)", minHeight: 64,
              fontSize: 20, fontWeight: 500,
            }}
          >
            Call {EMERGENCY} · emergency
          </a>
          <span className="muted" style={{ fontSize: 13 }}>
            On a phone this dials straight away. On a laptop, dial {EMERGENCY} from any phone.
          </span>

          <hr className="divider" style={{ margin: "8px 0" }} />

          <a href={`tel:${TELE_MANAS}`} className="btn2" style={{ minHeight: 56, fontSize: 16 }}>
            Call {TELE_MANAS} · Tele-MANAS
          </a>
          <span className="muted" style={{ fontSize: 13 }}>
            Free and confidential mental health support, in many languages, any time.
          </span>

          <hr className="divider" style={{ margin: "8px 0" }} />

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Link href="/me/reports" className="btn2">Report someone on Ally</Link>
          </div>

          <p className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginTop: 8 }}>
            Ally can&apos;t know what happens after you call, so it records nothing from this screen
            unless you also file a report. Opening this page tells no one.
          </p>
        </div>
      </main>
    </div>
  );
}
