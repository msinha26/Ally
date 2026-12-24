/* S1 - Welcome and sign in (PRD 7.2, Journey 1).
 *
 * RESTYLED 2026-12-21 to the PM's reference design: an editorial serif
 * headline, the sign-up card beside it, the four big questions as an
 * offset mosaic, the core beliefs, and a closing statement.
 *
 * EVERYTHING THAT MAKES IT WORK IS UNCHANGED - this is a restyle, not a
 * rebuild. The same `signupAction` server action, the same `via` hidden
 * field telling email from Google, the same googleOAuthConfigured()
 * branch to /api/auth/google/start, the same ?error banner and the same
 * /login link. Every class is prefixed .lp- (globals.css), so no screen
 * behind the login moves.
 *
 * THE PHOTOGRAPHS ARE IN, in the reference's own placements (PM
 * 2026-12-21: "ADD THE IMAGES THE WAY THEY ARE ADDED ON THE LANDING
 * SCREEN") - served from public/landing/ rather than hot-linked from
 * the host the reference pointed at, so the front door does not depend
 * on somebody else's server staying up.
 *
 * TWO THINGS FROM THE REFERENCE ARE STILL NOT HERE:
 *
  *   - ITS TESTIMONIALS ("Karan, 29", "Mina, 24") and its founder quote
 *     ("- Sana, Co-founder"). Ally has no users yet, and the PM said so
 *     herself on 2026-12-20: "till the time we don't have enough people
 *     on the platform". Invented people recommending the product is a
 *     claim Ally cannot make, on the one page that has to be trusted
 *     before anybody signs up. The sections return the day there are
 *     real ones.
 *   - "Thousands of people have already made their new city home", for
 *     the same reason: it is a traction number, and it is not true yet.
 */

import Link from "next/link";
import { LandingShell } from "@/components/LandingShell";
import { GoogleIcon } from "@/components/GoogleIcon";
import { signupAction } from "@/lib/actions";
import { googleOAuthConfigured } from "@/lib/google-oauth";

const SIGNUP_ERROR: Record<string, string> = {
  taken: "There's already an account for that address. Try logging in instead.",
  invalid_email: "That doesn't look like an email address.",
  weak_password: "Use at least 12 characters.",
};

function Arrow() {
  return (
    <svg className="lp-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

/** The sign-up card. Rendered twice - at the top and at the foot of the
 *  page - so the ids it needs are passed in rather than repeated. */
function SignupCard({ idPrefix, error }: { idPrefix: string; error?: string }) {
  return (
    <div className="lp-signup">
      <h2 className="lp-signup-title">Welcome to Ally</h2>
      <p className="lp-signup-sub">New in town? Let&apos;s get you settled.</p>

      {error && (
        <div role="alert" className="notice notice-warn" style={{ fontSize: 13, marginTop: 14 }}>
          {SIGNUP_ERROR[error] ?? SIGNUP_ERROR.invalid_email}
          {error === "taken" && (
            <>
              {" "}
              <Link href="/login">Log in</Link>.
            </>
          )}
        </div>
      )}

      {/* With the OAuth key pair set this is the real flow: the round trip
          to Google, with Ally never seeing a password. Without it, the
          stub asks for the address and takes the same path as email -
          including the confirmation link, which both routes send. */}
      {googleOAuthConfigured() ? (
        <a href="/api/auth/google/start" className="lp-btn-ghost">
          <GoogleIcon />
          <span>Continue with Google</span>
        </a>
      ) : (
        <form action={signupAction}>
          <input type="hidden" name="via" value="google" />
          <label className="lp-field" htmlFor={`${idPrefix}-gmail`}>
            <span>Your Gmail address</span>
            <input
              id={`${idPrefix}-gmail`} className="lp-input" type="email" name="email"
              placeholder="name@gmail.com" autoComplete="email" required
            />
          </label>
          <button type="submit" className="lp-btn-ghost"><GoogleIcon /><span>Continue with Google</span></button>
        </form>
      )}

      <div className="lp-divider">or sign up with email</div>

      <form action={signupAction}>
        <input type="hidden" name="via" value="email" />
        <label className="lp-field" htmlFor={`${idPrefix}-email`}>
          <span>Email</span>
          <input
            id={`${idPrefix}-email`} className="lp-input" type="email" name="email"
            placeholder="name@email.com" autoComplete="email" required
          />
        </label>
        <label className="lp-field" htmlFor={`${idPrefix}-password`}>
          <span>Password</span>
          <input
            id={`${idPrefix}-password`} className="lp-input" type="password" name="password"
            placeholder="At least 12 characters" autoComplete="new-password" minLength={12} required
          />
        </label>
        <button type="submit" className="lp-btn">
          <span>Sign up with email</span>
          <Arrow />
        </button>
      </form>

      <p className="lp-confirm">
        We&apos;ll send a link to confirm your email, whichever way you sign up.
      </p>
      <p className="lp-account">
        <Link href="/login">I already have an account</Link>
      </p>
    </div>
  );
}

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; via?: string }>;
}) {
  const { error } = await searchParams;

  /* A signed-in person never sees the landing: after sign-up the server
     action redirects to /onboarding, but on a cold lambda that RSC
     navigation can be abandoned and the browser stays on "/" - so the
     landing itself moves them on (2026-12-24). */
  const { currentAccount } = await import("@/lib/session");
  const account = await currentAccount();
  if (account?.confirmedAt) {
    const store = await import("@/lib/store");
    store.setActingUser(account.userId);
    const { redirect } = await import("next/navigation");
    /* PM 2026-12-24: decide /home vs /onboarding from the PERSISTED
       completion marker, not the in-memory one - on a cold lambda the
       in-memory marker is empty and a person who FINISHED onboarding was
       sent to /onboarding ("launching itsmyally takes me to onboarding,
       not the landing"). Strict read with retries, exactly like
       requireUser: a definitive confirmed_at sends them to /home; a
       definitive null means onboarding really is unfinished; a database
       that cannot be reached must never bounce a signed-in user back
       into onboarding, so that case goes to /home and is logged. */
    let dest: "/home" | "/onboarding" = "/onboarding";
    if (store.hasCompletedOnboarding()) {
      dest = "/home";
    } else {
      const { fetchProfileConfirmedAtStrict } = await import("@/lib/persist");
      let confirmedAt: string | null = null;
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          confirmedAt = await fetchProfileConfirmedAtStrict(account.userId);
          lastError = null;
          break;
        } catch (e) {
          lastError = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      if (confirmedAt) {
        store.markOnboardingCompleted(confirmedAt);
        dest = "/home";
      } else if (lastError) {
        console.error("[landing] completion-marker read failed 4x, sending signed-in user to /home:", lastError instanceof Error ? lastError.message : lastError);
        dest = "/home";
      }
    }
    redirect(dest);
  }

  /* The landing body is shared with the login screen (LandingShell); this
     screen only supplies the sign-up card in the two card slots and the
     header's Log in link. */
  return (
    <LandingShell
      headerLink={
        <Link href="/login" className="lp-login">
          <span className="lp-underline">Log in</span>
        </Link>
      }
      heroCard={<SignupCard idPrefix="hero" error={error} />}
      finalCard={<SignupCard idPrefix="final" />}
    />
  );
}
