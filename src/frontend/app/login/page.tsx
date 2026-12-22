/* S1b - Log in (item 2)

   The other way in. Sign-up is on S1; this screen only ever authenticates an
   address that already exists - there is NO sign-up option here, no link,
   no button.

   PM 2026-12-08: "Login screen ... should have similar look as landing page
   with similar graphic or a slightly different one." It now uses the
   landing's own .lp scope: same header, same hero grid, the same
   /landing/arrival.jpg illustration and the same lp-signup card chrome -
   only the card's contents are login: email + password, Log in, and the
   Google option for passwordless accounts.

   NO ROLE SELECTION. There is no role control here, and none in sign-up: who
   is staff is decided by rules.roleForEmail from the address, at every
   sign-in (items 23 to 25). */

import { Logo } from "@/components/Logo";
import { loginAction, loginGoogleAction, resendAction } from "@/lib/actions";
import { googleOAuthConfigured } from "@/lib/google-oauth";

function Arrow() {
  return (
    <svg className="lp-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string }>;
}) {
  const { error, email } = await searchParams;

  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <Logo width={84} />
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div>
              <h1 className="lp-h1">Welcome back</h1>
              <p className="lp-lead">
                Your plan, your rhythm and the people you have met are where you left them.
              </p>

              <figure style={{ margin: 0 }}>
                <div className="lp-illus">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="lp-illus-img"
                    src="/landing/arrival.jpg"
                    width={1600}
                    height={640}
                    alt="A moving-in scene: one person pulling a suitcase, another carrying a box, a child with a box of their own, stacked cartons and a potted plant by a tall window"
                  />
                </div>
                <figcaption className="lp-caption">
                  A door you know, and the light left on. Ally picks up from here.
                </figcaption>
              </figure>
            </div>

            <div>
              <div className="lp-signup">
                <h2 className="lp-signup-title">Log in</h2>
                <p className="lp-signup-sub">Pick up where you left off.</p>

                {error === "mismatch" && (
                  <div role="alert" className="notice notice-danger" style={{ fontSize: 13, marginTop: 14 }}>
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
                  <div className="notice notice-warn" style={{ fontSize: 13, marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                    <span>
                      <strong>This address isn&apos;t confirmed yet.</strong> Open the link Ally emailed
                      you, or send yourself a fresh one.
                    </span>
                    <form action={resendAction}>
                      <input type="hidden" name="email" value={email ?? ""} />
                      <button type="submit" className="lp-btn-ghost" style={{ width: "100%" }}>
                        Send the link again
                      </button>
                    </form>
                  </div>
                )}

                {/* An account created through Google has no password, so this is
                    how it gets back in (review I2). With the OAuth key pair set it
                    is the real flow; without it, the stub asks for the address. */}
                {googleOAuthConfigured() ? (
                  <a href="/api/auth/google/start" className="lp-btn-ghost">
                    <span>Continue with Google</span>
                  </a>
                ) : (
                  <form action={loginGoogleAction}>
                    <input type="hidden" name="via" value="google" />
                    <label className="lp-field" htmlFor="login-gmail">
                      <span>Your Gmail address</span>
                      <input
                        id="login-gmail" className="lp-input" type="email" name="email"
                        placeholder="name@gmail.com" autoComplete="email" required
                      />
                    </label>
                    <button type="submit" className="lp-btn-ghost">Continue with Google</button>
                  </form>
                )}

                <div className="lp-divider">or log in with email</div>

                <form action={loginAction}>
                  <label className="lp-field" htmlFor="login-email">
                    <span>Email</span>
                    <input
                      id="login-email"
                      className="lp-input"
                      type="email"
                      name="email"
                      placeholder="name@email.com"
                      autoComplete="email"
                      defaultValue={email ?? ""}
                      required
                    />
                  </label>
                  <label className="lp-field" htmlFor="login-password">
                    <span>Password</span>
                    <input
                      id="login-password"
                      className="lp-input"
                      type="password"
                      name="password"
                      placeholder="Your password"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <button type="submit" className="lp-btn">
                    <span>Log in</span>
                    <Arrow />
                  </button>
                </form>

                {/* LOGIN ONLY: no sign-up link, button or hint exists on this
                    screen. The sign-up entry point lives on the landing
                    page, never here. */}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
