/* Sign-up, step 2 - check your email (item 1).

   No session exists yet. Confirming the address is what proves it, so this
   screen is a dead end until the person opens the link. */

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { resendAction } from "@/lib/actions";

export default async function SignupSentPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; resent?: string }>;
}) {
  const { to, resent } = await searchParams;
  /* The dev mailbox (/dev/mail) is 404 in production by design, and the
     outbox is per-process there, so no dev affordance is shown in a
     production build - only the real "check your email" card. */
  const dev = process.env.NODE_ENV !== "production";

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>Check your email</h1>

          {resent && <div className="notice notice-info">A fresh link is on its way.</div>}

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
              Ally sent a confirmation link to{" "}
              <strong>{to ?? "your address"}</strong>. Open it and you&apos;re in. The link works for
              48 hours.
            </p>
            <span className="muted" style={{ fontSize: 13 }}>
              Nothing about you is kept until you confirm and agree to what Ally uses.
            </span>

            <form action={resendAction}>
              <input type="hidden" name="email" value={to ?? ""} />
              <button type="submit" className="btn2" style={{ width: "100%" }}>
                Send the link again
              </button>
            </form>
          </div>

          {/* The stubbed transport, named as such - development builds only.
              In production the dev mailbox is 404 and the outbox is
              per-process, so nothing dev-flavoured is rendered there. */}
          {dev && (
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <strong style={{ fontFamily: "var(--font-head)", fontSize: 14 }}>
                In this build, email is stubbed
              </strong>
              <span className="muted">
                Nothing is actually sent. The message is waiting in the development mailbox, where you
                can open the same link.
              </span>
              <Link href="/dev/mail" className="btn2" style={{ minHeight: 44 }}>
                Open the development mailbox
              </Link>
            </div>
          )}

          <Link href="/login" style={{ fontSize: 13, textAlign: "center" }}>
            Already confirmed? Log in
          </Link>
        </div>
      </main>
    </div>
  );
}
