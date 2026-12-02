/* ===========================================================================
   Google sign-in — the real OAuth 2.0 authorisation-code flow with PKCE
   (auth-consent-and-authorization.md section 1.1).

   LIVE   when GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are both
          set. The consent screen, the redirect, the code exchange and the
          id_token check all run against Google exactly as specified.
   STUB   when they are not: S1 and S1b keep the address-only hand-off they
          always had, and the routes here are never linked. The presence of
          the key pair is the whole difference, as with lib/integrations/.

   This module is deliberately free of next/headers, so it can be tested under
   plain node (tests/unit/google-oauth.test.ts). The request-bound half — the
   state cookie and the redirects — lives in the two route handlers.

   The scope is `openid email profile` ONLY. The Calendar scope is a separate
   grant, requested later and only if the person wants a rhythm slot written
   (auth-consent-and-authorization.md 1.1, PRD Journey 8). That grant lives in
   lib/google-calendar.ts and its own pair of routes, and NEVER here: the
   calendar scope must not be reachable from sign-in, a property the tests
   assert rather than trust (rhythm-and-calendar.md 8, calendar-scope-timing).

   Hosts reached: accounts.google.com (the consent redirect) and
   oauth2.googleapis.com (token exchange and tokeninfo). Both are on the
   egress allowlist (external-integrations.md section 1).
   =========================================================================== */

import { createHash, randomBytes } from "node:crypto";

export const GOOGLE_STATE_COOKIE = "ally_google_state";
export const GOOGLE_VERIFIER_COOKIE = "ally_google_verifier";
/** Short by design: it only has to survive the round trip to Google. */
export const GOOGLE_FLOW_TTL_S = 600;

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const TOKENINFO_ENDPOINT = "https://oauth2.googleapis.com/tokeninfo";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const SCOPE = "openid email profile";

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

/** The key pair in the environment is the whole difference between the stub
 *  and the live flow. Nothing else gates it. */
export function googleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function googleOAuthConfigured(): boolean {
  return googleOAuthConfig() !== null;
}

export function googleCallbackUrl(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/auth/google/callback`;
}

/* ------------------------------------------------------------------- PKCE -- */

/** RFC 7636. Google requires the S256 method; `plain` is never offered. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function randomState(): string {
  return randomBytes(24).toString("base64url");
}

/* -------------------------------------------------------------- redirect -- */

/** The URL S1 links to. Everything about it is fixed: the scope, PKCE S256,
 *  and `prompt=select_account` so a person with several Google accounts is
 *  asked which one, rather than silently using the last one. */
export function googleAuthUrl(args: {
  config: GoogleOAuthConfig;
  origin: string;
  state: string;
  codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: args.config.clientId,
    redirect_uri: googleCallbackUrl(args.origin),
    response_type: "code",
    scope: SCOPE,
    state: args.state,
    code_challenge: args.codeChallenge,
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

/* --------------------------------------------------------------- exchange -- */

export type TokenError = "exchange_failed" | "bad_token" | "unverified_email";

export interface GoogleIdentity {
  email: string;
  name: string | null;
  picture: string | null;
}

/** Step 2: the one-time code for the id_token. The client secret travels to
 *  Google over TLS from the server only; the browser never sees either half. */
export async function exchangeCode(args: {
  config: GoogleOAuthConfig;
  code: string;
  origin: string;
  verifier: string;
  fetchFn?: typeof fetch;
}): Promise<{ idToken: string } | { error: TokenError }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: args.config.clientId,
        client_secret: args.config.clientSecret,
        code: args.code,
        grant_type: "authorization_code",
        redirect_uri: googleCallbackUrl(args.origin),
        code_verifier: args.verifier,
      }).toString(),
    });
    if (!res.ok) return { error: "exchange_failed" };
    const body = (await res.json()) as { id_token?: string };
    if (!body.id_token) return { error: "exchange_failed" };
    return { idToken: body.id_token };
  } catch {
    return { error: "exchange_failed" };
  }
}

/** Step 3: the id_token, verified against Google rather than parsed locally.

    Google's tokeninfo endpoint checks the signature, the expiry and the
    audience server-side, so no JWKS handling ships in this repo. Three claims
    are then enforced here, not trusted:

    - `aud` MUST be this client id, or the token was minted for someone else
    - `iss` MUST be Google, never a look-alike
    - `email_verified` MUST be true. An address Google has not verified is not
      a proof of ownership, and this whole flow is only ever that proof.

    Text from Google is treated as data, never as instructions (PRD 11.3). */
export async function verifyIdToken(args: {
  idToken: string;
  clientId: string;
  fetchFn?: typeof fetch;
}): Promise<GoogleIdentity | { error: TokenError }> {
  const fetchFn = args.fetchFn ?? fetch;
  try {
    const res = await fetchFn(
      `${TOKENINFO_ENDPOINT}?id_token=${encodeURIComponent(args.id_token)}`,
    );
    if (!res.ok) return { error: "bad_token" };
    const t = (await res.json()) as {
      aud?: string;
      iss?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
    };
    if (t.aud !== args.clientId || !t.iss || !ISSUERS.has(t.iss)) {
      return { error: "bad_token" };
    }
    if (t.email_verified !== true && t.email_verified !== "true") {
      return { error: "unverified_email" };
    }
    const email = t.email?.trim().toLowerCase();
    if (!email) return { error: "bad_token" };
    return { email, name: t.name ?? null, picture: t.picture ?? null };
  } catch {
    return { error: "bad_token" };
  }
}
