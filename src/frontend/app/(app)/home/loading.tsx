/* PM 2026-12-26/27: this segment's loading.tsx SHADOWS (app)/loading.tsx, and
   it used to return null without the onboarding cookie - so every normal
   visit or tab switch back to Home showed a BLANK screen while the rails
   built. Now every Home load shows the standard loader (row 1 animated
   "ally", row 2 "Just a moment", row 3 "Ally is getting things ready for
   you."); the landing right after onboarding's "Looks right" instead shows
   the special message (the complete route sets a short-lived
   ally-just-onboarded cookie, cleared once landed). */
import { cookies } from "next/headers";
import { AllyLoader } from "@/components/AllyLoader";

export const dynamic = "force-dynamic";

export default async function HomeLoading() {
  const jar = await cookies();
  if (jar.get("ally-just-onboarded")?.value === "1") {
    return (
      <AllyLoader
        minHeight="60vh"
        heading="Give us a moment. Ally is finding picks for you."
        sub="We’re putting together your personalised curation from what you told us."
      />
    );
  }
  return <AllyLoader minHeight="60vh" />;
}
