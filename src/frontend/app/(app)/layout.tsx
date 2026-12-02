import { SideNav, BottomNav } from "@/components/Nav";
import { requireUser } from "@/lib/session";
import { settingsAlerts } from "@/lib/store";

/**
 * The tab shell. Side nav above 860px, bottom bar at or below it, from one
 * markup tree so the two forms cannot drift (PRD 7.1).
 *
 * S17 "I'm in danger" lives OUTSIDE this shell, at /danger, so it is reachable
 * with no chrome, no consent gate and no network.
 */
/* This route reads live application state, so it is rendered per request.
   A statically prerendered copy would bake the seed in and lose every
   interaction. */
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  /* No session, no app. This also points the store at the signed-in person,
     which every screen below then reads (lib/store.ts actingUserId). */
  await requireUser();

  /* One call, both navs, so the two badges can never disagree (item 29). */
  const alerts = { count: settingsAlerts().count };

  return (
    <div className="app">
      <SideNav alerts={alerts} />
      <main className="main">{children}</main>
      <BottomNav alerts={alerts} />
    </div>
  );
}
