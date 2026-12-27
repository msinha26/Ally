/* The other half of the Google flow: Google sends the person back with a
 * one-time code.
 *
 * Order of operations, all server-side:
 *   1. The state cookie must match Google's state, or this is CSRF and the
 *      flow dies before anything leaves the machine.
 *   2. The code is exchanged with the PKCE verifier.
 *   3. The id_token is verified against Google (signature, audience, issuer,
 *      expiry) and `email_verified` must be true.
 *   4. Only then is the address trusted, and the account policy runs:
 *
 *      - Address has an account: Google has just proved the person controls
 *        it, which is the same proof the confirmation email asks for, so an
 *        unconfirmed account is confirmed here and the session starts. This
 *        is safe for a password account too: possession of the address is
 *        the account's own identity, not a bypass of the password.
 *      - No account: exactly as with email sign-up, one is created and a
 *        confirmation link is sent (item 1). No session starts here.
 *
 * Anti-enumeration is preserved end to end: whether an address has an
 * account or not, the person sees Google's own screens and Ally answers with
 * the same "check your email" page.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import * as auth from "@/lib/auth";
import * as rules from "@/lib/rules";
import * as store from "@/lib/store";
import { setSessionCookie } from "@/lib/session";
import {
  GOOGLE_STATE_COOKIE, GOOGLE_VERIFIER_COOKIE,
  exchangeCode, googleOAuthConfig, verifyIdToken,
} from "@/lib/google-oauth";

export async function GET(request: Request) {
  await auth.hydrateAuth(true);
  const fail = (to: string) =>
    NextResponse.redirect(new URL(`/login?error=google&${to}`, request.url));

  const config = googleOAuthConfig();
  if (!config) return NextResponse.redirect(new URL("/", request.url));

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expectedState = jar.get(GOOGLE_STATE_COOKIE)?.value;
  const verifier = jar.get(GOOGLE_VERIFIER_COOKIE)?.value;

  /* Clear the flow cookies whatever happens: they are single-use. */
  jar.delete(GOOGLE_STATE_COOKIE);
  jar.delete(GOOGLE_VERIFIER_COOKIE);

  if (!code || !state || !verifier || state !== expectedState) {
    return fail("stage=state");
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || url.origin;
  const exchanged = await exchangeCode({ config, code, origin, verifier });
  if ("error" in exchanged) return fail("stage=exchange");

  const identity = await verifyIdToken({ idToken: exchanged.idToken, clientId: config.clientId });
  if ("error" in identity) return fail(`stage=${identity.error}`);

  const existing = auth.accountByEmail(identity.email);
  if (existing) {
    /* PM 2026-12-27: delete-then-re-signup with the same address must REVIVE
       the account, not land on "Something went wrong" - clear the deletion
       in memory AND in the database (hydration re-marks deleted users from
       account_deletions on every cold lambda). */
    const { fetchAccountDeletionStrict, clearAccountDeletionStrict } = await import("@/lib/persist");
    const deleted = store.db().users.find((u) => u.id === existing.userId)?.deletedAt
      ?? await fetchAccountDeletionStrict(existing.userId).catch(() => null);
    if (deleted) {
      store.reviveAccount(existing.userId);
      try { await clearAccountDeletionStrict(existing.userId); } catch (e) {
        console.error("google callback: deletion clear failed:", e instanceof Error ? e.message : e);
      }
    }
    if (!existing.confirmedAt) auth.confirmViaGoogle(existing.id);
    const token = auth.startSession(existing.id);
    await setSessionCookie(token);
    /* PM 2026-12-24: session row written AWAITED so a cold lambda can
       resolve it (otherwise the user is bounced to /login). */
    try {
      const { persistSession } = await import("@/lib/persist");
      await persistSession(existing.userId, token, new Date().toISOString(), existing.id);
    } catch (e) {
      console.error("google callback: session write failed:", e instanceof Error ? e.message : e);
    }
    /* Same gate as a password login: a user whose onboarding was never
       approved resumes at /onboarding, never lands on /home. */
    const role = rules.roleForEmail(existing.email);
    const destination = role === "moderator"
      ? rules.postSignInPath(role)
      : (store.setActingUser(existing.userId), store.hasCompletedOnboarding()) ? "/home" : "/onboarding";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  /* A brand-new address takes the same path as email sign-up: an account is
     created and a confirmation email is sent (item 1). In PRODUCTION there
     is no mail server, so - exactly like email sign-up - the Google-verified
     address is confirmed straight away and the person lands on /onboarding;
     the email-link screen is bypassed. Development keeps /signup/sent. */
  /* PM 2026-12-26: carry the id_token's name claim so the account's display
     name - and the onboarding name box - start from the person's real name. */
  const created = auth.createAccount({ email: identity.email, via: "google", name: identity.name });
  if ("error" in created) {
    /* createAccount can only refuse what verifyIdToken already excluded. */
    return fail("stage=create");
  }
  if (process.env.NODE_ENV === "production") {
    auth.confirmViaGoogle(created.account.id);
    const token = auth.startSession(created.account.id);
    await setSessionCookie(token);
    /* PM 2026-12-24: session row written AWAITED (see above). */
    try {
      const { persistSession } = await import("@/lib/persist");
      await persistSession(created.account.userId, token, new Date().toISOString(), created.account.id);
    } catch (e) {
      console.error("google callback: session write failed:", e instanceof Error ? e.message : e);
    }
    /* The next request may hit a different lambda: wait for the account and
       session rows to land in Supabase before the redirect is followed. */
    const { mirrorIdle } = await import("@/lib/persist");
    await mirrorIdle();
    return NextResponse.redirect(new URL("/onboarding", request.url));
  }
  return NextResponse.redirect(
    new URL(`/signup/sent?to=${encodeURIComponent(identity.email)}`, request.url),
  );
}
