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
  /* PM 2026-12-24: a user who had answered every onboarding question landed
     on /login instead of the profile/summary approval screen. On a cold
     lambda the account can hydrate from Supabase with confirmed_at still
     NULL - production confirms the account at sign-up, but that write is a
     queued mirror task, and the read can lag it. A valid session cookie is
     proof of sign-in, so re-read confirmed_at STRICTLY (throwing) with
     retries before believing "unconfirmed": a definitive null in production
     is mirror lag, not a real unconfirmed account (production never leaves
     one); in development the email-link flow still owns that gate. If the
     database cannot be reached at all, the person is already signed in -
     pass the gate and log, never bounce. */
  if (account && !account.confirmedAt) {
    const { fetchAccountByIdStrict } = await import("./persist");
    let confirmedAt: string | null = null;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const fresh = await fetchAccountByIdStrict(account.id);
        confirmedAt = fresh?.confirmedAt ?? null;
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    if (confirmedAt) {
      account.confirmedAt = confirmedAt;
    } else if (lastError) {
      console.error("[requireUser] confirmed_at read failed 4x, passing the gate:", lastError instanceof Error ? lastError.message : lastError);
      account.confirmedAt = new Date().toISOString();
    } else if (process.env.NODE_ENV === "production") {
      /* Definitive null in production with a valid session: mirror lag
         (sign-up confirms in-process). Trust the session, repair the row. */
      account.confirmedAt = new Date().toISOString();
      const persist = await import("./persist");
      persist.mirror(() => persist.persistAccount(account));
    }
  }
  if (!account || !account.confirmedAt) redirect("/login");
  store.setActingUser(account.userId);
  /* Cold lambda: hydrate THIS account's completion marker so a finished
     onboarding is not restarted and an abandoned one resumes via its draft.
     All reads are keyed by the acting user - accounts never overlap.

     PM 2026-12-24 URGENT: a signed-in user on /home was bounced to
     /onboarding while the chatbot was "thinking" - the post-action
     re-render landed on a cold lambda where the single marker read failed
     transiently, sbSelect answered [] (indistinguishable from "no row"),
     and the (app) layout's gate redirected. The read is now STRICT (throws
     on failure) and retried; only a definitive empty answer means "not
     done". If the database cannot be reached at all, the person is already
     signed in and was already past this gate once, so the gate is passed
     rather than bouncing them - logged loudly either way. */
  if (!store.hasCompletedOnboarding()) {
    const { fetchProfileConfirmedAtStrict } = await import("./persist");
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
    } else if (lastError) {
      console.error("[requireUser] completion-marker read failed 4x, passing the gate:", lastError instanceof Error ? lastError.message : lastError);
      store.markOnboardingCompleted(new Date().toISOString());
    } else {
      /* PM 2026-12-24 URGENT: a DEFINITIVE null can still mean a lost write,
         not an unfinished journey - the completion marker used to travel on
         the fire-and-forget mirror, and a lambda freeze right after the
         response killed it (the user reached /home on the warm lambda, then
         the next tab hit a cold lambda, read null, and was bounced back to
         /onboarding at their draft's question). onboarding_answers rows are
         written ONLY by the complete path, so their presence proves the
         journey finished: repair the marker and pass the gate instead of
         bouncing. A genuinely unfinished user has no answers rows and is
         still sent to /onboarding to resume. */
      const { hasCompletionEvidenceStrict, persistConfirmedAtStrict } = await import("./persist");
      let answered = false;
      try {
        /* Stacked proof of a finished journey: raw answers (complete path),
           the review screen's AI draft, or a persisted draft with no
           applicable question left unanswered - the last one survives even
           a freeze that killed the whole complete-time queue. */
        answered = await hasCompletionEvidenceStrict(account.userId);
      } catch {
        answered = false;
      }
      if (answered) {
        const repairedAt = new Date().toISOString();
        store.markOnboardingCompleted(repairedAt);
        try {
          await persistConfirmedAtStrict(account.userId, repairedAt);
        } catch (e) {
          console.error("[requireUser] confirmed_at repair write failed:", e instanceof Error ? e.message : e);
        }
      }
    }
  }
  /* Cold lambda: pull this account's rhythm slots and plan steps (per-account
     hydration, merged by id inside store.hydrateUserContent). hydrateUserContent
     also restores the city - re-point the acting user so the active city
     (and with it every area snapshot) is the person's own again.

     PM 2026-12-28: this is the single biggest cost in every request - 29
     Supabase round trips, and this line runs on EVERY page and all 52
     server actions. /emergency, which renders almost nothing, measured
     4.5s in production because of it. hydrateUserContent holds a short
     per-process window now (HYDRATION_TTL_MS) so one interaction pays it
     once instead of two or three times; the call stays exactly here, and
     a cold process still reads everything. */
  await store.hydrateUserContent(account.userId);
  store.setActingUser(account.userId);
  return { account, role: rules.roleForEmail(account.email) };
}
