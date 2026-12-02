/* S15 — Settings (items 20, 28, 29; was /me)

   Everything Ally knows, and every control, in one screen. Three things here
   are the point of it:

     every learned line is individually correctable or removable, and removing
     one actually changes the next suggestion (R-07);

     gender and age group appear HERE, in the owner's own view, marked
     "Private, never shown", and in no other view in the product (R-05);

     the two outstanding tasks — verification, and giving Ally a way to reach
     you — are named at the top and highlighted in place, rather than sitting
     as two permanent cards on Home (item 29). The Settings tab carries a dot
     while either is outstanding, so it is visible from every screen.

   There is NO moderator console link. Who is staff is decided by the account's
   email, and a user is never told the console exists (item 22). */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { meView, settingsAlerts } from "@/lib/store";
import { Avatar } from "@/components/Trust";
import { LanternIcon } from "@/components/Lantern";
import { LearningRow, PublicSummaryToggle, CheckinSettingsForm } from "../me/Controls";
import { ConnectionsSection } from "@/components/Connections";

export const dynamic = "force-dynamic";

const LANG: Record<string, string> = { en: "English", hi: "Hindi", kn: "Kannada", ta: "Tamil", ur: "Urdu" };
const GENDER: Record<string, string> = { woman: "Woman", man: "Man", other: "Other", undisclosed: "Prefer not to say" };
const AGE: Record<string, string> = { "18_24": "18 to 24", "25_34": "25 to 34", "35_44": "35 to 44", "45_plus": "45 or over" };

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
            {/* Area, verification and Lanterns on ONE line (item 35): they are
                three facts about the same person, not three sections. */}
            <span
              className="meta"
              style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}
            >
              {m.basics.areaName && <span>{m.basics.areaName}</span>}
              {m.basics.areaName && <span aria-hidden="true">·</span>}
              <span>{m.verification.state === "verified" ? "Verified" : "Unverified"}</span>
              <span aria-hidden="true">·</span>
              <LanternIcon size={15} />
              <span>{m.lanterns} {m.lanterns === 1 ? "Lantern" : "Lanterns"}</span>
              {m.badge && <span className="pill pill-accent">{m.badge}</span>}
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
          {alerts.channels && (
            <Link href="/settings?task=channels#channels" style={{ fontSize: 14 }}>
              Ally can&apos;t reach you yet
            </Link>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            Neither of these locks anything. You can ask, get picks, chat and follow your plan right
            now.
          </span>
        </div>
      )}

      {/* ---------- your profile, in Ally's words ---------- */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row">
          <strong className="h2">How Ally sees you</strong>
          <span className="pill pill-neutral">Private to you</span>
        </div>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{m.summaryPrivate}</p>
      </div>

      {/* ---------- what Ally has learned ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">What Ally has learned</strong>
        {m.learnings.length === 0 ? (
          <span className="muted" style={{ fontSize: 14 }}>
            Nothing yet. This fills up as you give feedback on suggestions, including the places you
            like.
          </span>
        ) : (
          m.learnings.map((l) => <LearningRow key={l.id} id={l.id} statement={l.statement} source={l.source} />)
        )}
        <span className="muted" style={{ fontSize: 12 }}>
          Remove any line and Ally stops using it, and will not work it out again from the same
          evidence. None of this trains a model: it lives here, in your profile.
        </span>
      </div>

      {/* ---------- what others see ---------- */}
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

      {/* ---------- basics ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Basics</strong>
        <Row label="Usual spend" value={m.basics.budgetMinor !== null ? `₹${(m.basics.budgetMinor / 100).toFixed(0)}` : "not set"} />
        <Row label="Your area" value={m.basics.areaName ?? "not sure yet"} />
        <Row label="Office or college" value={m.basics.anchorName ?? "not set"} />
        <Row label="Languages" value={m.languages.map((l) => `${LANG[l.code] ?? l.code} (${l.level})`).join(", ")} />
        <Row label="Open to new people" value={m.openToPeople ? "Yes" : "No"} />
        {/* The old Me tab showed these; Settings is the profile now, so the
            person can see what they told Ally, not only be ranked by it. */}
        <Row
          label="Personality"
          value={`${m.personality.socialEnergy}, ${m.personality.initiative} initiative, ${m.personality.pace} pace`}
        />
        <Row label="Interests" value={m.interests.join(", ") || "nothing set"} />
        <Row label="Never suggest" value={m.absoluteNos.join(", ") || "nothing set"} />
      </div>

      {/* ---------- how Ally reached you (item 20) ---------- */}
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

      {/* ---------- helping ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Helping others</strong>
        {m.helperSettings ? (
          <>
            <Row label="Role" value={m.helperSettings.role} />
            <Row label="Weekly limit" value={m.helperSettings.weeklyLimit === null ? "no limit set" : String(m.helperSettings.weeklyLimit)} />
          </>
        ) : (
          <>
            <span className="muted" style={{ fontSize: 14, lineHeight: 1.55 }}>
              You haven&apos;t offered to help yet. Once you feel settled, Ally will ask whether
              you&apos;d like to answer questions about your area, be company for someone, both, or
              neither.
            </span>
            <Link href="/reports" className="btn2">See your reports</Link>
          </>
        )}
      </div>

      {/* ---------- private ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10, borderStyle: "dashed" }}>
        <div className="row">
          <strong className="h2">Private</strong>
          <span className="pill pill-neutral">Never shown to anyone</span>
        </div>
        <Row label="Gender" value={GENDER[m.privateAttributes.gender]} />
        <Row label="Age group" value={AGE[m.privateAttributes.ageBand]} />
        <span className="muted" style={{ fontSize: 12 }}>
          These appear on this screen and nowhere else in Ally. Not on your profile, not to a helper,
          not to a moderator. Ally keeps them only so you, or someone else, can ask to hear from
          women only.
        </span>
      </div>

      {/* ---------- sign out ---------- */}
      <form action="/logout" method="post">
        <button type="submit" className="btn2" style={{ width: "100%" }}>Sign out</button>
      </form>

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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ fontSize: 14, gap: 16 }}>
      <span className="muted">{label}</span>
      <span style={{ textAlign: "right", textTransform: label === "Role" ? "capitalize" : undefined }}>{value}</span>
    </div>
  );
}
