/* The development mailbox.

   A stub for the transactional email provider. In the architecture of record a
   confirmation email is a BullMQ job to a provider in ap-south-1; here the
   message lands in an in-process outbox and is rendered below, so the
   confirmation step is demonstrable with no keys and nothing leaving the
   machine (ADR-0002).

   This route would not exist in production. */

import Link from "next/link";
import { notFound } from "next/navigation";
import { outbox } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function DevMailPage() {
  /* Development only, and enforced rather than asserted. In production this
     route would publish the address of everyone who has signed up, and a live
     confirmation link for each — rule 4, and an account takeover. */
  if (process.env.NODE_ENV === "production") notFound();

  const messages = outbox();

  return (
    <div className="app">
      <main className="main">
        <div className="wrap mid" style={{ gap: 14, paddingTop: 8 }}>
          <Link href="/" className="back">← Welcome</Link>
          <h1 className="h1" style={{ fontSize: 26 }}>Development mailbox</h1>

          <div className="notice notice-info">
            <strong>Not a real inbox.</strong> The real system sends these through the email provider.
            Nothing here has left this machine, and this route does not exist in production.
          </div>

          {messages.length === 0 ? (
            <div className="card flat">
              <span className="muted" style={{ fontSize: 14 }}>
                Nothing sent yet. Sign up on the welcome screen and the confirmation email appears here.
              </span>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="row" style={{ alignItems: "baseline" }}>
                  <strong className="h2" style={{ fontSize: 15 }}>{m.subject}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{m.sentAt.slice(0, 16).replace("T", " ")}</span>
                </div>
                <span className="meta">To {m.to}</span>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>{m.body}</p>
                {m.link && (
                  <Link href={m.link} className="btn" style={{ minHeight: 44 }}>
                    Confirm my email
                  </Link>
                )}
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
