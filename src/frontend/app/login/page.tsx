/* S1b — Log in (item 2)

   The other way in. Sign-up is on S1; this screen only ever authenticates an
   address that already exists.

   NO ROLE SELECTION. There is no role control here, and none in sign-up: who
   is staff is decided by rules.roleForEmail from the address, at every
   sign-in (items 23 to 25). */

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ReturnScene } from "@/components/ReturnScene";
import { loginAction, loginGoogleAction, resendAction } from "@/lib/actions";
import { googleOAuthConfigured } from "@/lib/google-oauth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string }>;
}) {
  const { error, email } = await searchParams;

  return (
    <div className="app">
      <main className="main">
        {/* PM 2026-12-08: "Login screen ... should have similar look as
            landing page with similar graphic or a slightly different one."

            The same two-column warm-wash the landing uses, so arriving
            here from "I already have an account" does not feel like
            leaving the product. The left column carries the welcome and
            the picture; the form keeps its own column, exactly as sign-up
            does, so the thing you came to do is never below the fold on a
            laptop. Both collapse to one column on a phone through .split
            itself - nothing new was added for that. */}
        <div className="split warm-wash">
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
              Pick up where you left off
            </p>

            <h1 className="h1" style={{ fontSize: "clamp(30px, 5.5vw, 40px)", lineHeight: 1.05 }}>
              Welcome back
            </h1>

            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, color: "var(--ink-muted)", maxWidth: 440 }}>
              Your plan, your rhythm and the people you have met are where you left them.
            </p>

            {/* The companion to the landing's arrival: same hand, later in
                the story. See components/ReturnScene.tsx for why it is a
                different scene rather than the same one again. */}
            <figure style={{ margin: "4px 0 0", maxWidth: 440 }}>
              <div className="arrival">
                <ReturnScene />
              </div>
              <figcaption className="arrival-note">
                A door you know, and the light left on. Ally picks up from here.
              </figcaption>
            </figure>
          </div>

          <div className="col" style={{ gap: 16 }}>

          {error === "mismatch" && (
            <div role="alert" className="notice notice-danger">
              Those details don&apos;t match. Check the address and the password and try again.
              {" "}
              {/* The dead end behind the PM's 2026-12-10 report: an account
                  created through Google has NO password by design, so every
                  password attempt on it lands here with nothing to try next.
                  Said for EVERY mismatch, never only when the address is a
                  Google one - which would reveal that the address exists and
                  turn this screen into a way to enumerate who is on Ally,
                  the very thing auth.authenticate returns one answer to
                  prevent. Generic, so it leaks nothing and still unsticks
                  the person who is stuck. */}
              If you signed up with Google, use <strong>Continue with Google</strong> below:
              that account has no password.
            </div>
          )}

          {error === "unconfirmed" && (
            <div className="notice notice-warn" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span>
                <strong>This address isn&apos;t confirmed yet.</strong> Open the link Ally emailed you,
                or send yourself a fresh one.
              </span>
              <form action={resendAction}>
                <input type="hidden" name="email" value={email ?? ""} />
                <button type="submit" className="btn2" style={{ minHeight: 44 }}>
                  Send the link again
                </button>
              </form>
            </div>
          )}

          <form action={loginAction} className="card" style={{ padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
            <label className="field">
              Email
              <input
                type="email"
                name="email"
                className="input"
                placeholder="name@email.com"
                autoComplete="email"
                defaultValue={email ?? ""}
                required
              />
            </label>

            <label className="field">
              Password
              <input
                type="password"
                name="password"
                className="input"
                placeholder="Your password"
                autoComplete="current-password"
                required
              />
            </label>

            <button type="submit" className="btn">Log in</button>
          </form>

          {/* An account created through Google has no password, so this is
              how it gets back in (review I2). With the OAuth key pair set it
              is the real flow; without it, the stub asks for the address. */}
          {googleOAuthConfigured() ? (
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
                Signed up with Google?
              </strong>
              <a
                href="/api/auth/google/start"
                className="btn2"
                style={{ textAlign: "center", display: "block" }}
              >
                Continue with Google
              </a>
            </div>
          ) : (
          <form action={loginGoogleAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
              Signed up with Google?
            </strong>
            <label className="field">
              Your Gmail address
              <input type="email" name="email" className="input" placeholder="name@gmail.com" autoComplete="email" required />
            </label>
            <button type="submit" className="btn2">Continue with Google</button>
          </form>
          )}

          <Link href="/" style={{ fontSize: 13, textAlign: "center" }}>
            I&apos;m new here — sign up
          </Link>

          {/* PM rule 2026-12-03 ("I am entering real customer data. There is
              no test data."): the demo-account card is gone, along with the
              demo account itself. A person signs in with their OWN account,
              and there is nothing else to say on the login screen. */}

          </div>
        </div>
      </main>
    </div>
  );
}
