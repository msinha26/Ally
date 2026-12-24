/* S6 - Verify your ID (R-06, Journeys 1 and 10)

   Verification blocks NOTHING before day 14. Full access meanwhile, with the
   profile shown as unverified so others can judge how much weight to give it
   (PRD 2.4, Journey 1 step 4). */

import Link from "next/link";
import { requireUser } from "@/lib/session";
import { currentUser, meView } from "@/lib/store";
import { IdUpload } from "./IdUpload";

const DOCS = ["Aadhaar", "Passport", "Driving licence", "Voter ID"];

/* This route reads live application state, so it is rendered per request.
   A statically prerendered copy would bake the seed in and lose every
   interaction. */
export const dynamic = "force-dynamic";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ uploaded?: string; error?: string }>;
}) {
  await requireUser();
  const { uploaded, error } = await searchParams;

  const me = currentUser();
  const v = meView().verification;

  return (
    <div className="app">
      <main className="main">
        {/* KYC screen typography is the app's own, pinned here so a scoped
            stylesheet can never drift it: body text is --font-body, the
            h1/h2 headings ride --font-head through their classes. The
            reference design's display font is deliberately NOT adopted. */}
        <div className="wrap narrow" style={{ gap: 16, fontFamily: "var(--font-body)" }}>
          {/* PM 2026-12-24: the KYC screen is reached FROM Settings, so Back
              returns to Settings, not Home. */}
          <Link href="/settings" className="back">← Settings</Link>
          <h1 className="h1" style={{ fontSize: 26 }}>Verify your ID</h1>

          {/* The confirmation stays on this screen, where the upload happened
              (item 27). */}
          {uploaded && (
            <div role="status" className="notice notice-info">
              <strong>ID uploaded successfully.</strong> Our team will review and get back to you
              shortly.
            </div>
          )}

          {error && (
            <div role="alert" className="notice notice-warn">{error}</div>
          )}

          {v.state === "verified" ? (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="pill pill-safe" style={{ alignSelf: "flex-start" }}>Verified</span>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>
                You&apos;re verified. Your profile shows a verified badge, and your reviews of places
                now count towards what other people see.
              </p>
            </div>
          ) : v.state === "submitted" ? (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="pill pill-warn" style={{ alignSelf: "flex-start" }}>Checking</span>
              <strong className="h2">Your ID is being checked</strong>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                This usually takes a few hours. You keep full access while it happens, and we&apos;ll
                tell you as soon as it&apos;s done.
              </p>
            </div>
          ) : (
            <>
              <div className="notice notice-warn">
                <strong>{v.daysLeft} {v.daysLeft === 1 ? "day" : "days"} left.</strong> Everyone on
                Ally verifies a government photo ID within 14 days of signing up. Until then your
                profile is shown as unverified. After day 14 the account is removed.
              </div>

              {/* PM 2026-12-21: the Settings KYC card now carries a "Why KYC?"
                  button beside "Start KYC", so the explanation it points at
                  needs an anchor to land on. */}
              <div id="why" className="card" style={{ display: "flex", flexDirection: "column", gap: 12, scrollMarginTop: 80 }}>
                <strong className="h2">Why Ally asks</strong>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                  Ally connects you with strangers nearby. Everyone verifying is what makes that
                  reasonable. The check also confirms you&apos;re 18 or over.
                </p>

                <strong className="h2" style={{ marginTop: 6 }}>Which IDs work</strong>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {DOCS.map((d) => <span key={d} className="pill pill-neutral">{d}</span>)}
                </div>

                <strong className="h2" style={{ marginTop: 6 }}>How it&apos;s stored</strong>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
                  Encrypted, on servers in India, readable only by the verification check and, if a
                  check fails, by a moderator. You can&apos;t download it back, and no other member
                  ever sees it. It is deleted when your account is.
                </p>

                <IdUpload />
              </div>

              <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                Nothing in Ally is locked until day 14. You can ask, get picks, chat and follow your
                plan right now, as {me.displayName} with an unverified badge.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
