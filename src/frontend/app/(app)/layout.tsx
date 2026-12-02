import { SideNav, BottomNav } from "@/components/Nav";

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

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <SideNav />
      <main className="main">{children}</main>
      <BottomNav />
    </div>
  );
}
