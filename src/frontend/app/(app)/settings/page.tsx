/* S15 - Settings (items 20, 28, 29)

   The CONTROLS, and only the controls: what others see of you, KYC,
   the ways Ally reaches you, check-ins, opening yourself as a helper, and
   deleting the account. Who you ARE - the story, the summary at a glance,
   basics, likes - lives on the Profile tab.

   Two things here are the point of it:

     the two outstanding tasks - KYC, and connecting a tool - are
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
import { WhyKycPopup } from "@/components/WhyKycPopup";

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
    /* PM 2026-12-21: the whole screen sits in the .st- scope now, from the
       summary card at the top to the delete button at the foot - one card,
       one pill, one tick, one 44px button, taken off the two mockups. The
       store reads, the server actions and every field name are untouched. */
    <div className="wrap mid st">
      <div className="page-head">
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexDirection: "row" }}>
          <Avatar initials={m.initials} size={56} />
          <div style={{ minWidth: 0 }}>
            <h1 className="h1" style={{ fontSize: 26 }}>{m.displayName}</h1>
            {/* PM 2026-12-17: the profile-pointer line under the name is
                removed from the Settings header. */}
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
      <PublicSummaryToggle summary={m.publicSummary.summary} visible={m.publicSummary.visible} savedAt={m.publicSummary.updatedAt ?? null} />

      {/* ---------- KYC (renamed from Verification, PM 2026-12-08:
          "Rename verification to KYC") ---------- */}
      <div id="verification" className="st-card" style={{ scrollMarginTop: 80, ...highlight("verification") }}>
        <div className="st-head">
          <div>
            <strong className="st-title">KYC</strong>
            <p className="st-sub">
              {m.verification.state === "verified"
                ? "Verified"
                : m.verification.state === "submitted"
                  ? "Being checked"
                  : `Not done · ${m.verification.daysLeft} of 14 days left`}
            </p>
          </div>
          <span className={m.verification.state === "verified" ? "st-pill st-pill-green" : "st-pill st-pill-amber"}>
            {m.verification.state === "verified"
              ? "Done"
              : m.verification.state === "submitted"
                ? "Being checked"
                : "Pending"}
          </span>
        </div>
        {/* The card used to BE the link. The mockup puts the action in a
            button at the foot of the card, beside the "why" - so the link
            is a button now, and /verify is the same route it always was. */}
        <div className="st-btn-row">
          <Link href="/verify" className="st-btn st-btn-dark" style={{ textDecoration: "none" }}>
            {m.verification.state === "verified" ? "View KYC" : "Start KYC"}
          </Link>
          {/* PM 2026-12-24: "Why KYC?" opens a POPUP that explains why KYC
              is required - not a jump to /verify#why. */}
          <WhyKycPopup />
        </div>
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
        <p className="st-aside">
          Nothing marked pending locks anything. You can ask, get picks, chat and follow your plan
          right now. The dot on the Settings tab clears once these are done.
        </p>
      )}

      {/* ---------- delete account (item 20) ---------- */}
      <div className="st-danger">
        <h2 className="st-danger-title">Delete my account and data</h2>
        <p className="st-danger-copy">
          Everything about you is erased within 30 days. Reports and moderator decisions are kept for
          a year, for other people&apos;s safety.
        </p>
        {/* PM 2026-12-20 review: one tap used to do it. Deleting is not a
            toggle and cannot be taken back, so it is ticked first - and the
            action checks the tick server-side, because a form can be posted
            without ever being rendered. */}
        <form action={deleteAccountAction}>
          <label className="st-row st-row-left st-row-top st-danger-check">
            <input type="checkbox" name="confirm" value="yes" required className="st-check" />
            <span className="st-check-label">
              I understand my account and my data will be deleted, and that this cannot be undone.
            </span>
          </label>
          <button type="submit" className="st-btn-danger">
            Delete my account
          </button>
        </form>
      </div>
    </div>
  );
}
