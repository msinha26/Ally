/* Sign-up, step 2 - check your email (item 1).

   No session exists yet. Confirming the address is what proves it, so this
   screen is a dead end until the person opens the link. */

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { resendAction } from "@/lib/actions";
import { fetchConfirmLinkForEmail } from "@/lib/persist";

export default async function SignupSentPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; resent?: string }>;
}) {
  const { to, resent } = await searchParams;
  /* The dev mailbox (/dev/mail) is 404 in production by design, and the
     outbox is per-process there, so in production the confirmation link
     is read from Supabase and shown on this page instead. */
  const prod = process.env.NODE_ENV === "production";
  const confirmLink = prod && to ? await fetchConfirmLinkForEmail(to.trim().toLowerCase()) : null;
  const dev = !prod;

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

          {/* Development: the stubbed transport and the dev mailbox. Production:
              no mail server, so the live confirmation link from Supabase is
              shown directly (scoped to the address just entered). */}
          {confirmLink ? (
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <strong style={{ fontFamily: "var(--font-head)", fontSize: 14 }}>
                No mail server on this deployment
              </strong>
              <span className="muted">
                Nothing is actually sent here. Open your confirmation link directly:
              </span>
              <Link href={confirmLink} className="btn2" style={{ minHeight: 44 }}>
                Confirm your email
              </Link>
            </div>
          ) : dev && (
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
