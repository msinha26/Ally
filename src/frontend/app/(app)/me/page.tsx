/* S15 — Me: How Ally sees you (Journeys 10, 13, R-07)

   Everything Ally knows, and every control, in one screen. Two things here are
   the point of the whole screen:

     every learned line is individually correctable or removable, and removing
     one actually changes the next suggestion;

     gender and age group appear HERE, in the owner's own view, marked
     "Private, never shown", and in no other view in the product. */

import Link from "next/link";
import { meView } from "@/lib/store";
import { Avatar } from "@/components/Trust";
import { LearningRow, PublicSummaryToggle, CheckinSettingsForm } from "./Controls";
import { ConnectionsSection } from "@/components/Connections";

const LANG: Record<string, string> = { en: "English", hi: "Hindi", kn: "Kannada", ta: "Tamil", ur: "Urdu" };
const GENDER: Record<string, string> = { woman: "Woman", man: "Man", other: "Other", undisclosed: "Prefer not to say" };
const AGE: Record<string, string> = { "18_24": "18 to 24", "25_34": "25 to 34", "35_44": "35 to 44", "45_plus": "45 or over" };

export default function MePage() {
  const m = meView();

  return (
    <div className="wrap mid">
      <div className="row">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Avatar initials={m.initials} size={52} />
          <div>
            <h1 className="h1" style={{ fontSize: 26 }}>{m.displayName}</h1>
            <span className="meta">
              {m.basics.areaName}
              {m.verification.state === "verified" ? " · Verified" : " · Unverified"}
            </span>
          </div>
        </div>
      </div>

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
            Nothing yet. This fills up as you give feedback on suggestions.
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
      <Link href="/verify" className="card flat row" style={{ textDecoration: "none", color: "var(--ink)" }}>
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

      {/* ---------- basics ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Basics</strong>
        <Row label="Usual spend" value={m.basics.budgetMinor !== null ? `₹${(m.basics.budgetMinor / 100).toFixed(0)}` : "not set"} />
        <Row label="Your area" value={m.basics.areaName ?? "not sure yet"} />
        <Row label="Office or college" value={m.basics.anchorName ?? "not set"} />
        <Row label="Languages" value={m.languages.map((l) => `${LANG[l.code] ?? l.code} (${l.level})`).join(", ")} />
        <Row label="Open to new people" value={m.openToPeople ? "Yes" : "No"} />
        <Row label="Never suggest" value={m.absoluteNos.join(", ") || "nothing set"} />
      </div>

      {/* ---------- connections ---------- */}
      <ConnectionsSection connections={m.connections} />

      {/* ---------- check-ins ---------- */}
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
            <Link href="/me/progress" className="btn2">See your progress</Link>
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

      {/* ---------- links out ---------- */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Link href="/me/reports" className="btn2">My reports</Link>
        <Link href="/me/progress" className="btn2">Your progress</Link>
        <Link href="/me/impact" className="btn2">Your impact, for helpers</Link>
        <Link href="/moderator" className="btn2">Moderator console (staff)</Link>
      </div>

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
