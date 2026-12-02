/* Onboarding's gate.

   The screen itself is a client component, so the session check lives here:
   a layout is a server component, and it runs before its children render. */

import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <>{children}</>;
}
