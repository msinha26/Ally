/* Sign-up, step 2 - check your email (item 1).

   No session exists yet. Confirming the address is what proves it, so this
   screen is a dead end until the person opens the link. */

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { resendAction } from "@/lib/actions";
import { outbox } from "@/lib/store";

export default async function SignupSentPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; resent?: string }>;
}) {
  const { to, resent } = await searchParams;
  /* PM 2026-12-18: sign-up must work in PRODUCTION too. The dev mailbox
     (/dev/mail) is deliberately 404 there, so in production the
     confirmation link is shown right here, read from the outbox. */
  const prod = process.env.NODE_ENV === "production";
  const confirmLink = prod && to
    ? [...outbox()].reverse().find((m) => m.to === to && m.subject === "Confirm your email for Ally")?.link ?? null
    : null;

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

          {/* The stubbed transport, named as such. In production the dev
              mailbox is 404 by design, so the confirmation link is shown
              directly instead. */}
          {confirmLink ? (
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
                No mail server on this deployment
              </strong>
              <span className="muted">
                Nothing is actually sent here. Open your confirmation link directly:
              </span>
              <Link href={confirmLink} className="btn2" style={{ minHeight: 44 }}>
                Confirm your email
              </Link>
            </div>
          ) : (
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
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
