/* Privacy policy - public, no session. Linked from the OAuth consent screen
   (Google Branding page) and the landing footer. */

import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function PrivacyPage() {
  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>Privacy policy</h1>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 15, lineHeight: 1.6 }}>
            <p style={{ margin: 0 }}>
              Ally (we, the app) helps people who have just moved to a new city. This policy
              describes what we collect and why, in plain words.
            </p>
            <p style={{ margin: 0 }}><strong>What we collect.</strong> The email address you sign up with (or your
              Google account&apos;s email and name, if you choose Sign in with Google); the answers you give
              during onboarding (your city, areas, food preferences, and similar); the places you bookmark,
              like or dislike; the questions you ask locals and their replies; and your check-in settings.
              We do not collect your precise location; areas are the names you pick or type.</p>
            <p style={{ margin: 0 }}><strong>Where it is stored.</strong> Account, profile and activity data are stored in
              our database (Supabase, hosted in India, ap-south-1). Session cookies keep you signed in for
              30 days on the device you use.</p>
            <p style={{ margin: 0 }}><strong>Who sees it.</strong> Your answers feed the suggestions Ally shows you. When you
              ask locals a question, the other participants see the question and your public summary only if
              you make it visible. We never sell your data, and we do not share it with advertisers.</p>
            <p style={{ margin: 0 }}><strong>Google sign-in.</strong> If you use Google, we receive only your email,
              name and profile picture from Google, and only to create and sign in to your account. We request
              the scopes "openid email profile" only.</p>
            <p style={{ margin: 0 }}><strong>Deletion.</strong> You can delete your account from Settings; this removes your
              account record and marks it deleted with the date and time.</p>
            <p style={{ margin: 0 }}><strong>Contact.</strong> Questions about this policy: the support email shown on
              the app consent screen.</p>
          </div>

          <Link href="/" style={{ fontSize: 13, textAlign: "center" }}>Back to Ally</Link>
          <Link href="/terms" style={{ fontSize: 13, textAlign: "center" }}>Terms of service</Link>
        </div>
      </main>
    </div>
  );
}
