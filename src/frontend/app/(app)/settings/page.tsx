/* S15 — Settings (items 20, 28, 29)

   The CONTROLS, and only the controls: what others see of you, verification,
   the ways Ally reaches you, check-ins, opening yourself as a helper, and
   deleting the account. Who you ARE — the story, the summary at a glance,
   basics, likes — lives on the Profile tab.

   Two things here are the point of it:

     the two outstanding tasks — verification, and connecting a tool — are
     named at the top and highlighted in place, rather than sitting as two
     permanent cards on Home (item 29). The Settings tab carries a dot while
     either is outstanding, so it is visible from every screen.

     every connection is its own grant: WhatsApp never implies email, and
     neither implies Google Calendar (PRD 8.7).

   There is NO moderator console link. Who is staff is decided by the account's
   email, and a user is never told the console exists (item 22). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { meView, settingsAlerts } from "@/lib/store";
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
            <span className="muted" style={{ fontSize: 12 }}>
              Who you are is on <Link href="/profile" style={{ fontSize: 12 }}>Profile</Link>. This
              screen is the controls.
            </span>
          </div>
        </div>
      </div>

      {/* ---------- what still needs you (item 29) ---------- */}
      {alerts.count > 0 && (
        <div
          className="card flat"
          style={{ borderColor: "var(--accent)", display: "flex", flexDirection: "column", gap: 8 }}
        >
          <strong className="h2" style={{ fontSize: 15 }}>Needs you</strong>
          {alerts.verification && (
            <Link href="/settings?task=verification#verification" style={{ fontSize: 14 }}>
              Verify your ID · {m.verification.daysLeft} of 14 days left
            </Link>
          )}
          {/* Each missing connection is named, in the same order as the
              channels section, so the dot and the fix never disagree. */}
          {alerts.whatsapp && (
            <Link href="/settings?task=channels#channels" style={{ fontSize: 14 }}>
              Connect WhatsApp — check-ins and reminders can&apos;t reach you without it
            </Link>
          )}
          {alerts.gmail && (
            <Link href="/settings?task=channels#channels" style={{ fontSize: 14 }}>
              Connect Gmail — the fallback when WhatsApp can&apos;t deliver
            </Link>
          )}
          {alerts.calendar && (
            <Link href="/settings?task=channels#channels" style={{ fontSize: 14 }}>
              Connect Google Calendar — for rhythm slots, written only when you say so
            </Link>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            None of these locks anything. You can ask, get picks, chat and follow your plan right
            now. The dot on the Settings tab clears once all four are done.
          </span>
        </div>
      )}

      {/* ---------- how others see you (editable) ---------- */}
      <PublicSummaryToggle summary={m.publicSummary.summary} visible={m.publicSummary.visible} />

      {/* ---------- verification ---------- */}
      <div id="verification" style={{ scrollMarginTop: 80 }}>
        <Link
          href="/verify"
          className="card flat row"
          style={{ textDecoration: "none", color: "var(--ink)", ...highlight("verification") }}
        >
          <span>
            <strong className="h2" style={{ display: "block" }}>Verification</strong>
            <span className="meta">
              {m.verification.state === "verified"
                ? "Verified"
                : m.verification.state === "submitted"
                  ? "Being checked"
                  : `Not done · ${m.verification.daysLeft} of 14 days left`}
            </span>
          </span>
          <span className={m.verification.state === "verified" ? "pill pill-safe" : "pill pill-warn"}>
            {m.verification.state === "verified" ? "Done" : "Open"}
          </span>
        </Link>
      </div>

      {/* ---------- how Ally reaches you (item 20) ---------- */}
      <div id="channels" style={{ scrollMarginTop: 80, ...highlight("channels") }}>
        <ConnectionsSection connections={m.connections} />
      </div>

      {/* ---------- check-in settings (item 20) ---------- */}
      <CheckinSettingsForm
        daily={m.checkins.dailyEnabled}
        weekly={m.checkins.weeklyEnabled}
        preferredTime={m.checkins.preferredTime}
        channels={m.checkins.channels}
      />

      {/* ---------- open to being a helper (yes/no toggle) ---------- */}
      <HelperToggle
        weeklyLimit={m.helperSettings?.weeklyLimit ?? null}
        role={m.helperSettings?.role ?? "both"}
        companyFor={m.helperSettings?.companyFor ?? "any"}
        stopped={m.helperSettings?.stopped ?? false}
      />

      {/* ---------- delete account (item 20) ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10, borderColor: "var(--danger-border)" }}>
        <strong className="h2">Delete my account and data</strong>
        <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
          Everything about you is erased within 30 days. Reports and moderator decisions are kept for
          a year, for other people&apos;s safety.
        </span>
        <button type="button" className="danger">Delete my account</button>
      </div>
    </div>
  );
}
