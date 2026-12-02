/* S2 — Consent (R-02, Journey 1 step 2)

   All five disclosures R-02 requires are here, and the screen does not pass
   review without them. "Not now" returns to S1 and keeps no data. */

import Link from "next/link";
import { requireUser } from "@/lib/session";
import { Logo } from "@/components/Logo";

const SECTIONS = [
  {
    title: "What Ally uses, and why",
    body:
      "Your onboarding answers, what you ask for, the feedback you give, and the areas you choose. All of it is used to make suggestions fit you, and for nothing else. Ally never infers your health, religion or caste, and never matches on them.",
  },
  {
    title: "Every chat message is checked",
    body:
      "Before a message is sent, Ally checks it for obscene, abusive or sexual content. If it fails, it is not sent and you are told why.",
  },
  {
    title: "A moderator can read a conversation only if you report it",
    body:
      "No one at Ally reads your chats. The one exception is a conversation you report and choose to share, so a moderator can act on it.",
  },
  {
    title: "A moderator may be alerted if a message signals real distress",
    body:
      "If something you write suggests you are in real distress, Ally shows you support numbers and alerts a moderator, who may reach out.",
  },
  {
    title: "Your data rights",
    body:
      "You can see everything Ally knows about you in How Ally sees you, correct or remove any line of it, and delete your account and all your data at any time. Data is erased within 30 days of deletion. Everything is stored on servers in India.",
  },
];

export default async function ConsentPage() {
  await requireUser();

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>Before we start</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }} className="muted">
            Ally needs your agreement before it collects anything about you. This is the whole of it,
            in plain words.
          </p>

          {SECTIONS.map((s) => (
            <div key={s.title} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 15 }}>{s.title}</strong>
              <span style={{ fontSize: 14, lineHeight: 1.55 }} className="muted">{s.body}</span>
            </div>
          ))}

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
            <Link href="/onboarding" className="btn">Agree and continue</Link>
            <Link href="/" className="btn2">Not now</Link>
            <span className="muted" style={{ fontSize: 12, textAlign: "center" }}>
              If you choose Not now, nothing about you is kept.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
