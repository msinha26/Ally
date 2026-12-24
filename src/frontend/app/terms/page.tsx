/* Terms of service - public, no session. Linked from the OAuth consent screen
   (Google Branding page) and the landing footer. */

import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function TermsPage() {
  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>Terms of service</h1>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 15, lineHeight: 1.6 }}>
            <p style={{ margin: 0 }}><strong>What Ally is.</strong> Ally is a helper for people in a new city: suggestions
              for places and routines, answers from locals, and a settle-in plan. It is not an emergency
              service - for emergencies, use your local emergency number.</p>
            <p style={{ margin: 0 }}><strong>Your account.</strong> You must be honest in your answers and keep your password
              private. One account per person. You can delete your account at any time from Settings.</p>
            <p style={{ margin: 0 }}><strong>Content.</strong> Answers from locals are other people&apos;s opinions, not verified
              facts. Ally&apos;s suggestions are generated and may be wrong - check opening hours, prices and
              availability yourself before relying on them.</p>
            <p style={{ margin: 0 }}><strong>Acceptable use.</strong> Do not use Ally to harass, spam or harm anyone, to share
              others&apos; private information, or to break the law. We may suspend accounts that do.</p>
            <p style={{ margin: 0 }}><strong>Availability.</strong> Ally is provided as-is, without warranty of any kind. We may
              change or pause the service; your data remains yours and can be deleted by you.</p>
            <p style={{ margin: 0 }}><strong>Changes.</strong> If these terms change materially, we will tell you in the app before
              they take effect.</p>
          </div>

          <Link href="/" style={{ fontSize: 13, textAlign: "center" }}>Back to Ally</Link>
          <Link href="/privacy" style={{ fontSize: 13, textAlign: "center" }}>Privacy policy</Link>
        </div>
      </main>
    </div>
  );
}
