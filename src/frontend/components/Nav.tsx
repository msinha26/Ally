"use client";

/* Seven tabs. A left sidebar above 860px, a bottom bar at or below it (PRD 7.1).
   One component, two rendered forms, so the two can never drift apart.

   The Settings tab carries a red dot while anything still needs the person -
   verification, or a way for Ally to reach them (item 29). One dot for any
   number of tasks, with the count in the accessible name, so the dot is never
   the only carrier. It reuses .blink, which already degrades to a static
   outline under prefers-reduced-motion.

   The Profile tab is the person's own page: who they are, what they told
   Ally, and what Ally has learned. Settings keeps the controls -
   verification, channels, check-ins, deleting the account. */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";

const TABS = [
  { id: "home", label: "Home", href: "/home" },
  /* PM 2026-12-20: renamed from "Your Questions". */
  { id: "chats", label: "My Queries", href: "/chats" },
  { id: "plan", label: "Plan", href: "/plan" },
  /* PM 2026-12-16: Rhythm and Bookmarks are SEPARATE tabs. */
  { id: "rhythm", label: "Rhythm", href: "/rhythm" },
  { id: "bookmarks", label: "Bookmarks", href: "/bookmarks" },
  { id: "profile", label: "Profile", href: "/profile" },
  { id: "reports", label: "Reports", href: "/reports" },
  { id: "settings", label: "Settings", href: "/settings" },
] as const;

export interface NavAlerts { count: number }

function activeTab(pathname: string): string {
  /* PM 2026-12-16: a question's answer page (/ask/[id], /requests/[id]/...)
     is part of Chats - "Your questions" lives there - so those routes must
     highlight Chats, not fall through to Home. */
  if (pathname.startsWith("/chats") || pathname.startsWith("/ask") || pathname.startsWith("/requests")) return "chats";
  if (pathname.startsWith("/plan")) return "plan";
  if (pathname.startsWith("/rhythm")) return "rhythm";
  if (pathname.startsWith("/bookmarks")) return "bookmarks";
  if (pathname.startsWith("/profile") || pathname.startsWith("/me")) return "profile";
  if (pathname.startsWith("/reports")) return "reports";
  if (pathname.startsWith("/settings")) return "settings";
  return "home";
}

const ICONS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V21H3z",
  chats: "M4 5h16v10H9l-5 4z",
  plan: "M5 4h14v16H5zM8 9h8M8 13h6",
  rhythm: "M4 12h4l2-5 3 10 2-5h5",
  bookmarks: "M6 3h12v18l-6-4-6 4z",
  profile: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0",
  reports: "M5 20V10M12 20V4M19 20v-6",
  settings: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
};

/** The outstanding-task dot. Decorative: the count rides in the link's
    accessible name beside it. */
function AlertDot({ count }: { count: number }) {
  return (
    <>
      <span className="alert-dot blink" aria-hidden="true" />
      <span className="sr-only">
        , {count} {count === 1 ? "thing needs" : "things need"} you
      </span>
    </>
  );
}

/* Emergency is always the last thing in the side nav, set apart by a rule so
   it never reads as a sixth destination (R-27). */
function EmergencyLink() {
  return (
    <Link
      href="/emergency"
      className="danger"
      style={{ justifyContent: "flex-start", fontSize: 14, gap: 10 }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      </svg>
      Emergency
    </Link>
  );
}

function Icon({ id }: { id: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[id]} />
    </svg>
  );
}

export function SideNav({ alerts }: { alerts: NavAlerts }) {
  const pathname = usePathname();
  const active = activeTab(pathname);

  return (
    <nav aria-label="Main" className="side">
      <Link href="/home" prefetch={true} style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 10px 24px", textDecoration: "none" }}>
        <Logo width={72} label="ally home" />
      </Link>

      {TABS.map((t) => (
        <Link key={t.id} href={t.href} prefetch={true} className="side-link" aria-current={active === t.id ? "page" : undefined}>
          <Icon id={t.id} />
          {t.label}
          {t.id === "settings" && alerts.count > 0 && <AlertDot count={alerts.count} />}
        </Link>
      ))}

      <div style={{ flex: 1 }} />

      {/* Safety is always one tap away, from the main menu too (R-27). */}
      <hr className="divider" style={{ margin: "8px 2px 10px" }} />
      <EmergencyLink />
    </nav>
  );
}

export function BottomNav({ alerts }: { alerts: NavAlerts }) {
  const pathname = usePathname();
  const active = activeTab(pathname);

  return (
    <nav aria-label="Main" className="bottom">
      {TABS.map((t) => (
        <Link key={t.id} href={t.href} prefetch={true} className="bottom-link" aria-current={active === t.id ? "page" : undefined}>
          <span className="tick" />
          <Icon id={t.id} />
          {t.label}
          {t.id === "settings" && alerts.count > 0 && <AlertDot count={alerts.count} />}
        </Link>
      ))}
    </nav>
  );
}
