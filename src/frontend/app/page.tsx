/* S1 — Welcome and sign in (PRD 7.2, Journey 1) */

import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function WelcomePage() {
  return (
    <div className="app">
      <main className="main">
        <div className="split">
          <div className="col" style={{ gap: 18 }}>
            <Logo width={84} />

            <p
              style={{
                margin: 0, fontSize: 11, fontWeight: 500, letterSpacing: "0.08em",
                textTransform: "uppercase", color: "var(--ink-muted)",
                display: "flex", alignItems: "center", gap: 8,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lantern)" }} />
              Your first 90 days
            </p>

            <h1 className="h1" style={{ fontSize: "clamp(32px, 6vw, 44px)", lineHeight: 1.05 }}>
              Your friend in a new city
            </h1>

            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, color: "var(--ink-muted)", maxWidth: 440 }}>
              Find what suits you, build a routine you love, and meet people who get it.
            </p>

            <div
              style={{
                display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "10px 16px", fontSize: 14, color: "var(--ink-soft)", maxWidth: 440,
              }}
            >
              {/* Personalisation first: it is the moat (PRD 1.3) and the brief's
                  "fit over volume" principle (PRD 4.7). Trust second, because a
                  recommendation nobody can check is worth nothing. */}
              <span>✓ Picks personalised to you</span>
              <span>✓ Local advice you can trust</span>
              <span>✓ Company when you want it</span>
              <span>✓ Verified and safe</span>
            </div>

            <div
              id="safety"
              className="card flat"
              style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, lineHeight: 1.5, color: "var(--ink-soft)", maxWidth: 440 }}
            >
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 15, color: "var(--ink)" }}>
                How Ally keeps you safe
              </strong>
              <span>
                Everyone verifies a government photo ID within 14 days. Numbers stay hidden unless you
                share them. Maps show neighbourhoods, never exact locations.
              </span>
            </div>
          </div>

          <div
            className="card"
            style={{ padding: 28, display: "flex", flexDirection: "column", gap: 14, maxWidth: 440, width: "100%", justifySelf: "center" }}
          >
            <h2 className="h2" style={{ fontSize: 24 }}>Welcome to Ally</h2>
            <p style={{ margin: "-6px 0 0", fontSize: 14 }} className="muted">
              New in town? Let&apos;s get you settled.
            </p>

            <Link href="/consent" className="btn2">Continue with Google</Link>

            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-muted)", fontSize: 12 }}>
              <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
              or sign up with email
              <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
            </div>

            <label className="field">
              Email
              <input type="email" className="input" placeholder="name@email.com" autoComplete="email" />
            </label>

            <label className="field">
              Password
              <input type="password" className="input" placeholder="At least 12 characters" autoComplete="new-password" />
            </label>

            <Link href="/consent" className="btn">Sign up with email</Link>

            <p style={{ margin: 0, fontSize: 12, textAlign: "center" }} className="muted">
              We&apos;ll send a link to confirm your email.
            </p>

            <Link href="/home" style={{ fontSize: 13, textAlign: "center" }}>
              I already have an account
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
