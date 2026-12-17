/* S15 — Settings (items 20, 28, 29)

   The CONTROLS, and only the controls: what others see of you, KYC,
   the ways Ally reaches you, check-ins, opening yourself as a helper, and
   deleting the account. Who you ARE — the story, the summary at a glance,
   basics, likes — lives on the Profile tab.

   Two things here are the point of it:

     the two outstanding tasks — KYC, and connecting a tool — are
     named at the top and highlighted in place, rather than sitting as two
     permanent cards on Home (item 29). The Settings tab carries a dot while
     either is outstanding, so it is visible from every screen.

     every connection is its own grant: Gmail never implies Google
     Calendar (PRD 8.7). (PM 2026-12-08, verbatim: "Remove connect with
     Whatapp from the UI in setting screen. Only gmail and calendar connect
     will be shown. keep the bakend Whatsapp integration code intact.")
     (PM 2026-12-08, verbatim: "Rename verification to KYC" - the section
     that was headed "Verification" is headed "KYC" now.)

   There is NO moderator console link. Who is staff is decided by the account's
   email, and a user is never told the console exists (item 22). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { meView, settingsAlerts } from "@/lib/store";
import { deleteAccountAction } from "@/lib/actions";
import { Avatar } from "@/components/Trust";
import { PublicSummaryToggle, CheckinSettingsForm, HelperToggle } from "../me/Controls";
import { ConnectionsSection } from "@/components/Connections";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ task?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  const { task } = await searchParams;
  const m = meView();
  const alerts = settingsAlerts();

  /* Only an arrival from the badge or the summary highlights a section. A
     plain visit to Settings is calm. */
  const highlight = (name: string) =>
    task === name
      ? { borderColor: "var(--accent)", boxShadow: "var(--shadow-pop)" }
      : undefined;

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexDirection: "row" }}>
          <Avatar initials={m.initials} size={56} />
          <div style={{ minWidth: 0 }}>
            <h1 className="h1" style={{ fontSize: 26 }}>{m.displayName}</h1>
            {/* PM 2026-12-16: the Profile hyperlink is removed - plain words
                only, no link out of the controls screen. */}
            <span className="muted" style={{ fontSize: 12 }}>
              Who you are is on Profile. This screen is the controls.
            </span>
          </div>
        </div>
      </div>

      {/* PM 2026-12-07: "Remove this section. Instead show pending at the
          right side of the sections that are not completed i.e which are
          pending user action."

          "Needs you" was a list of links to the sections immediately
          below it, so every outstanding thing appeared twice on one
          screen - once as a sentence at the top and once as the section
          itself. The state now sits on the section it belongs to, which
          is also where the control to fix it is.

          Nothing is lost but the duplication: the sentence explaining
          that none of this locks anything moves to the foot of the
          screen, where it covers all of them at once. */}

      {/* ---------- how others see you (editable) ---------- */}
      <PublicSummaryToggle summary={m.publicSummary.summary} visible={m.publicSummary.visible} />

      {/* ---------- KYC (renamed from Verification, PM 2026-12-08:
          "Rename verification to KYC") ---------- */}
      <div id="verification" style={{ scrollMarginTop: 80 }}>
        <Link
          href="/verify"
          className="card flat row"
          style={{ textDecoration: "none", color: "var(--ink)", ...highlight("verification") }}
        >
          <span>
            <strong className="h2" style={{ display: "block" }}>KYC</strong>
            <span className="meta">
              {m.verification.state === "verified"
                ? "Verified"
                : m.verification.state === "submitted"
                  ? "Being checked"
                  : `Not done · ${m.verification.daysLeft} of 14 days left`}
            </span>
          </span>
          <span className={m.verification.state === "verified" ? "pill pill-safe" : "pill pill-warn"}>
            {m.verification.state === "verified"
              ? "Done"
              : m.verification.state === "submitted"
                ? "Being checked"
                : "Pending"}
          </span>
        </Link>
      </div>

      {/* ---------- how Ally reaches you (item 20) ---------- */}
      <div id="channels" style={{ scrollMarginTop: 80, ...highlight("channels") }}>
        <ConnectionsSection
          connections={m.connections}
          pending={alerts.gmail || alerts.calendar}
        />
      </div>

      {/* ---------- check-in settings (item 20) ---------- */}
      <CheckinSettingsForm
        daily={m.checkins.dailyEnabled}
        weekly={m.checkins.weeklyEnabled}
        preferredTime={m.checkins.preferredTime}
        preferredDay={m.checkins.preferredDay}
        channels={m.checkins.channels}
      />

      {/* ---------- open to being a helper (yes/no toggle) ---------- */}
      <HelperToggle
        weeklyLimit={m.helperSettings?.weeklyLimit ?? null}
        role={m.helperSettings?.role ?? "both"}
        companyFor={m.helperSettings?.companyFor ?? "any"}
        stopped={m.helperSettings?.stopped ?? false}
      />

      {/* The reassurance that used to sit inside "Needs you". It was never
          about one section, so it reads better once, under all of them. */}
      {alerts.count > 0 && (
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
          Nothing marked pending locks anything. You can ask, get picks, chat and follow your plan
          right now. The dot on the Settings tab clears once all four are done.
        </span>
      )}

      {/* ---------- delete account (item 20) ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10, borderColor: "var(--danger-border)" }}>
        <strong className="h2">Delete my account and data</strong>
        <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
          Everything about you is erased within 30 days. Reports and moderator decisions are kept for
          a year, for other people&apos;s safety.
        </span>
        <form action={deleteAccountAction}>
          <button type="submit" className="danger">Delete my account</button>
        </form>
      </div>
    </div>
  );
}
