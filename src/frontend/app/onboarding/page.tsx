/* S4 - Onboarding. The server half: establish WHO is answering, and hand
   that identity to the client flow so the tab's draft can be checked
   against it (PM 2026-12-24: a draft from another account must never
   boot - signing up as a new email in a tab that had another account's
   draft showed that account's onboarding). */

import { requireUser } from "@/lib/session";
import OnboardingFlow from "./OnboardingFlow";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const { account } = await requireUser();
  return <OnboardingFlow userId={account.userId} />;
}
