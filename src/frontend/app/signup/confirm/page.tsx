/* Sign-up, step 3 — confirm the address (item 1).

   A valid token confirms, starts the session, and sends the person on by role.
   A used, expired or unknown token says which, and offers a fresh link.

   This page mutates, so it can never be prerendered. */

import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { confirmAccount, startSession } from "@/lib/auth";
import { setSessionCookie } from "@/lib/session";
import { postSignInPath, roleForEmail } from "@/lib/rules";
import { resendAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

const MESSAGE: Record<string, string> = {
  invalid: "That link isn't one of ours, or it has already been replaced by a newer one.",
  expired: "That link has expired. They last 48 hours.",
  used: "That link has already been used. If you're confirmed, just log in.",
};

export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const result = confirmAccount(token ?? "");

  if ("account" in result) {
    await setSessionCookie(startSession(result.account.id));
    /* A moderator goes to the console and never sees the newcomer flow. A
       newly confirmed user goes to consent first, not straight to Home. */
    const role = roleForEmail(result.account.email);
    redirect(role === "moderator" ? postSignInPath(role) : "/consent");
  }

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>That link didn&apos;t work</h1>

          <div role="alert" className="notice notice-warn">
            {MESSAGE[result.error] ?? MESSAGE.invalid}
          </div>

          <form action={resendAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label className="field">
              Your email
              <input type="email" name="email" className="input" placeholder="name@email.com" required />
            </label>
            <button type="submit" className="btn">Send me a new link</button>
          </form>

          <Link href="/login" style={{ fontSize: 13, textAlign: "center" }}>
            Log in instead
          </Link>
        </div>
      </main>
    </div>
  );
}
