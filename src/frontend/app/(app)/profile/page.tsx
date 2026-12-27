/* Profile - the person's own page.

   Everything the person has told Ally about themselves, and everything Ally
   has learned, in one place: the header facts (area, verification, Lanterns),
   the story as Ally reads it, the summary at a glance, the basics, and
   likes / dislikes.

   Controls stay on Settings (verification, channels, check-ins, delete).
   This screen is reading, and it is private: nothing here is shown to
   anybody else, except the public summary, which Settings governs. */

import { requireUser } from "@/lib/session";
import { NOT_ARRIVED_YET } from "@/lib/onboarding";
import Link from "next/link";
import { currentUser, meView, profile } from "@/lib/store";
import { Avatar } from "@/components/Trust";
import { LanternIcon } from "@/components/Lantern";
import { LearningsList } from "./LearningsList";
import { VerifyBadge } from "@/components/VerifyBadge";
import { languageLine } from "@/lib/format";
import { cityById, stateCode } from "@/lib/cities";
import { PrivateSummaryForm } from "./PrivateSummaryForm";

/* PM rule 2026-12-09, verbatim: "Language data is incorrect: remove
   (conversational), also fix why invalid language such as pa and bn is
   shown". The screen keeps no language map of its own any more: the
   shared one covers every language onboarding can store, and no level
   is appended. */
const GENDER: Record<string, string> = { woman: "Woman", man: "Man", other: "Other", undisclosed: "Prefer not to say" };
const AGE: Record<string, string> = { "18_24": "18 to 24", "25_34": "25 to 34", "35_44": "35 to 44", "45_plus": "45 or over" };
const MARITAL: Record<string, string> = { single: "Single", married: "Married", undisclosed: "Prefer not to say" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  const { saved } = await searchParams;

  const me = currentUser();
  const m = meView();
  const p = profile();

  /* PM 2026-12-16: this screen shows the LAST 14 DAYS of feedback only. A
     line with no timestamp predates the stamping and is kept - its age is
     unknown, not old. */
  const cutoff14d = Date.now() - 14 * 86_400_000;
  const recentLearnings = m.learnings.filter((l) => !l.at || new Date(l.at).getTime() >= cutoff14d);

  /* The move date is a fact the User already carries. Shown as the month it
     happened, because "November 2026" is what a person says, not a date. */
  const arrived = me.arrivedOn ? new Date(me.arrivedOn) : null;
  const movedHere = arrived
    ? `${MONTHS[arrived.getMonth()]} ${arrived.getFullYear()}`
    : /* She answered the arrival question - "Not arrived yet" - so
         "not set yet" is a lie about her own answer (PM request
         2026-12-03). Her answer is shown as she gave it. */
      m.onboardingAnswers.arrived_on?.value === NOT_ARRIVED_YET
        ? "Not arrived yet"
        : null;

  return (
    <div className="wrap mid">
      {/* ---------- the header: name, area, verification, Lanterns ---------- */}
      <div className="page-head">
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexDirection: "row" }}>
          <Avatar initials={m.initials} size={56} />
          <div style={{ minWidth: 0 }}>
            {/* PM 2026-12-24: the heading says whose profile this is -
                "YOUR ALLY PROFILE" above the name, in the shared label
                style (small caps). */}
            <span className="label" style={{ display: "block", margin: "0 0 2px" }}>YOUR ALLY PROFILE</span>
            {/* PM rule 2026-12-09, verbatim: "Verified profile icon - blue,
                unverified profile icon- gray. Place the icons next to the
                user's name". The badge sits beside the NAME itself now,
                not in the line under it: blue rosette with a check when
                verified, gray rosette with a question mark when not.
                The title and aria-label keep the words for hover and
                screen readers. */}
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {/* The name is NOT editable here: the ID verification check
                  owns it, and a pass writes the document's name onto the
                  profile by default. Everything else is Edit's to change. */}
              <h1 className="h1" style={{ fontSize: 26, margin: 0 }}>{m.displayName}</h1>
              <VerifyBadge verified={m.verification.state === "verified"} />
            </div>
            <span
              className="meta"
              style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}
            >
              {/* PM 2026-12-24: left of the lanterns, the settle-in area with
                  its state code - "Koramangla, KN". Right of the lanterns,
                  Newcomer when onboarding said they are new to the city,
                  Helper when they said they have been living here. */}
              {m.basics.areaName && (
                <span>
                  {m.basics.areaName}
                  {(() => {
                    const code = stateCode(cityById(me.cityId ?? "")?.state ?? null);
                    return code ? `, ${code}` : "";
                  })()}
                </span>
              )}
              {m.basics.areaName && <span aria-hidden="true">·</span>}
              <LanternIcon size={15} />
              <span>{m.lanterns} {m.lanterns === 1 ? "Lantern" : "Lanterns"}</span>
              {m.badge && <span className="pill pill-accent">{m.badge}</span>}
              <span className="pill pill-neutral">
                {me.memberKind === "newcomer" ? "Newcomer" : "Helper"}
              </span>
            </span>
          </div>
        </div>
      </div>

      {saved && (
        <div role="status" className="notice notice-info">Saved. Your profile shows the new details.</div>
      )}

      {/* ---------- how Ally sees you, EDITED IN PLACE ----------
          PM 2026-12-16: Save shows only once the textbox has been edited -
          the client component tracks that and renders the button on dirty. */}
      <PrivateSummaryForm summary={p.summaryPrivate} savedAt={p.summaryUpdatedAt ?? null} />

      {/* ---------- summary at a glance, and the edit that changes it ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <strong className="h2">Summary at a glance</strong>
          <Link href="/profile/edit" className="btn2 btn-slim-dark" style={{ minWidth: 100 }}>Edit</Link>
        </div>
        {/* The profession question is free text and can be skipped while the
            occupation question ("professional / student / homemaker") is
            still answered - showing "not set yet" then is a lie about an
            answer the person gave (PM report 2026-12-15), so the occupation
            answer is the fallback, never a guess. */}
        <Row
          label="Profession"
          value={p.profession ?? m.onboardingAnswers.occupation?.value ?? "not set yet"}
        />
        <Row label="Moved from" value={p.movedFrom ?? "not set yet"} />
        <Row label="Native place" value={p.nativePlace ?? "not set yet"} />
        {/* PM 2026-12-08, verbatim: "Current city = city you moved from
            or moving from. So, current city can be removed." The row
            said nothing the move rows do not: the city is the one the
            person moved to, already shown as "Moved here" and carried by
            every screen's context; a second row for the same fact was
            the second entry the Rhythm work had just retired elsewhere. */}
        <Row label="Moved here" value={movedHere ?? "not set yet"} />
        <Row
          label="Eating preferences"
          value={p.eatingPreferences ? p.eatingPreferences.split(" | ").join(", ") : "not set yet"}
        />
        <Row label="Weekends" value={p.weekends ?? "not set yet"} />
        <Row label="Passion and hobbies" value={p.passion ?? "not set yet"} />
        <Row label="Goals and aspirations" value={p.goals ?? "not set yet"} />
        <span className="muted" style={{ fontSize: 12 }}>
          Anything not set yet, Ally asks for in onboarding or a check-in - it is never guessed.
        </span>
      </div>

      {/* ---------- basics ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">Basics</strong>
        <Row label="Usual spend" value={m.basics.budgetMinor !== null ? `₹${(m.basics.budgetMinor / 100).toFixed(0)}` : "not set"} />
        <Row label="Your area" value={m.basics.areaName ?? "not sure yet"} />
        {/* PM 2026-12-08, verbatim: "Value for Office or value for
            college needs to be captured." The onboarding question now
            asks for it on the move branch, and this row shows the
            person's own words first - the office or college name or
            address exactly as they typed it - falling back to the area
            pin the edit form sets, and only then "not set". */}
        <Row
          label="Office or college"
          value={m.onboardingAnswers.anchor_address?.value ?? m.basics.anchorName ?? "not set"}
        />
        <Row label="Languages" value={languageLine(m.languages)} />
        <Row label="Open to new people" value={m.openToPeople ? "Yes" : "No"} />
        {/* PM decision, 2026-12-03: this row stays exactly as it is, with no
            "not set yet" and no new personality question. The values are the
            curation-side profile (seeded ambivert/medium/steady until the
            person's own words say otherwise), and it is obvious to the reader
            that what shows here reflects what you told Ally you prefer. */}
        <Row
          label="Personality"
          value={`${m.personality.socialEnergy}, ${m.personality.initiative} initiative, ${m.personality.pace} pace`}
        />
        {/* The PM's rule (2026-12-03): the user's own answers belong in
            Basics. Asked in onboarding, stored on the private attributes,
            shown here - never guessed, "Prefer not to say" is an answer
            too. The PUBLIC summary still excludes it by design (R-privacy):
            this row is the person's own view of their own answer. */}
        <Row label="Single or married" value={MARITAL[m.privateAttributes.maritalStatus ?? "undisclosed"]} />
        <Row label="Gender" value={GENDER[m.privateAttributes.gender]} />
        <Row label="Age group" value={m.privateAttributes.ageBand ? AGE[m.privateAttributes.ageBand] : "not set"} />
      </div>

      {/* ---------- likes and dislikes ---------- */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {/* Same Edit as the summary card above, on the header row - but
            to this section's OWN edit screen, which holds only the two
            rows below (Likes, Never suggest), not the whole profile. */}
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <strong className="h2">Likes and dislikes</strong>
          <Link href="/profile/edit/likes" className="btn2 btn-slim-dark" style={{ minWidth: 100 }}>Edit</Link>
        </div>
        <Row label="Likes" value={m.interests.join(", ") || "not set yet"} />
        {/* A hard filter on suggestions, never a ranking penalty (R-13). */}
        <Row label="Never suggest" value={m.absoluteNos.join(", ") || "nothing set"} />
        <span className="muted" style={{ fontSize: 12 }}>
          Your likes shape what Curated for you suggests. Your dislikes never reach a screen.
        </span>
      </div>

      {/* ---------- what Ally has learned ----------
          PM 2026-12-16: this screen shows the LAST 14 DAYS of feedback only,
          and paginates after a max of 3 entries per page. */}
      <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <strong className="h2">What Ally has learned</strong>
        <span className="muted" style={{ fontSize: 12 }}>Your feedback from the last 14 days.</span>
        {recentLearnings.length === 0 ? (
          <span className="muted" style={{ fontSize: 14 }}>
            Nothing yet. This fills up as you give feedback on suggestions.
          </span>
        ) : (
          <LearningsList learnings={recentLearnings} />
        )}
        {/* No help text under the learnings on purpose. Like/dislike rows
            carry no Remove button (PM 2026-12-16: feedback is changed only
            from the curation page), so there is nothing here to explain. */}
      </div>

      {/* ---------- sign out ---------- */}
      {/* Signing out is about the person's identity, so it lives on the
          Profile tab, beside the account itself - not among the controls. */}
      <form action="/logout" method="post">
        <button type="submit" className="btn2" style={{ width: "100%" }}>Sign out</button>
      </form>

      {/* ---------- where the controls live ---------- */}
      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        KYC, how Ally reaches you, check-in settings, your public summary and deleting
        your account live on{" "}
        <Link href="/settings" style={{ fontSize: 12 }}>Settings</Link>.
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ fontSize: 14, gap: 16 }}>
      <span className="muted">{label}</span>
      <span style={{ textAlign: "right" }}>{value}</span>
    </div>
  );
}
