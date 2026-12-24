/* The request-bound half of auth: the session cookie and the gate.
 *
 * Split from lib/auth.ts so that module stays testable under plain node -
 * next/headers only resolves inside a request. Everything here is a thin
 * wrapper over lib/auth.ts, which holds the decisions.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionAccountHydrated } from "./auth";
import * as rules from "./rules";
import * as store from "./store";
import type { Account, AccountRole } from "./types";

export const SESSION_COOKIE = "ally_session";

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 86_400,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function currentAccount(): Promise<Account | null> {
  return sessionAccountHydrated(await sessionToken());
}

/**
 * The gate on every signed-in screen. Resolves the session, points the store
 * at that person, and returns the account with its derived role.
 *
 * The role is computed here from the email every time. It is never read from
 * the request, a form, or a stored column (items 23 to 25).
 */
export async function requireUser(): Promise<{ account: Account; role: AccountRole }> {
  const account = await currentAccount();
  if (!account || !account.confirmedAt) redirect("/login");
  store.setActingUser(account.userId);
  /* Cold lambda: hydrate THIS account's completion marker so a finished
     onboarding is not restarted and an abandoned one resumes via its draft.
     All reads are keyed by the acting user - accounts never overlap. */
  if (!store.hasCompletedOnboarding()) {
    const { fetchProfileConfirmedAt } = await import("./persist");
    const confirmedAt = await fetchProfileConfirmedAt(account.userId);
    if (confirmedAt) store.markOnboardingCompleted(confirmedAt);
  }
  /* Cold lambda: pull this account's rhythm slots and plan steps (per-account
     hydration, merged by id inside store.hydrateUserContent). */
  await store.hydrateUserContent(account.userId);
  return { account, role: rules.roleForEmail(account.email) };
}
