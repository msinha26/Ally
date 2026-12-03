/* S1b — Log in (item 2)

   The other way in. Sign-up is on S1; this screen only ever authenticates an
   address that already exists.

   NO ROLE SELECTION. There is no role control here, and none in sign-up: who
   is staff is decided by rules.roleForEmail from the address, at every
   sign-in (items 23 to 25). */

import Link from "next/link";
import { Logo } from "@/components/Logo";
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
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>Welcome back</h1>

          {error === "mismatch" && (
            <div role="alert" className="notice notice-danger">
              Those details don&apos;t match. Check the address and the password and try again.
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
      </main>
    </div>
  );
}
