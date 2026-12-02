/* The start of the Google flow (S1 and S1b link here when the key pair is
 * set — see lib/google-oauth.ts).
 *
 * One GET: mint the state and the PKCE verifier, keep both in httpOnly
 * cookies for the round trip, and redirect to Google's consent screen. No
 * session exists yet and none is created; that happens on the callback, only
 * after Google has proved the address.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  GOOGLE_STATE_COOKIE, GOOGLE_VERIFIER_COOKIE, GOOGLE_FLOW_TTL_S,
  googleAuthUrl, googleOAuthConfig, pkcePair, randomState,
} from "@/lib/google-oauth";

export async function GET(request: Request) {
  const config = googleOAuthConfig();
  if (!config) {
    /* Not reachable from the screens, which only link here when configured.
       Anyone who navigates by hand is pointed back at sign-up. */
    return NextResponse.redirect(new URL("/?via=google", request.url));
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const state = randomState();
  const { verifier, challenge } = pkcePair();

  (await cookies()).set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: GOOGLE_FLOW_TTL_S,
    secure: process.env.NODE_ENV === "production",
  });
  (await cookies()).set(GOOGLE_VERIFIER_COOKIE, verifier, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: GOOGLE_FLOW_TTL_S,
    secure: process.env.NODE_ENV === "production",
  });

  return NextResponse.redirect(
    googleAuthUrl({ config, origin, state, codeChallenge: challenge }),
  );
}
