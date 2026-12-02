"use client";

/* Five tabs. A left sidebar above 860px, a bottom bar at or below it (PRD 7.1).
   One component, two rendered forms, so the two can never drift apart. */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";

const TABS = [
  { id: "home", label: "Home", href: "/home" },
  { id: "chats", label: "Chats", href: "/chats" },
  { id: "plan", label: "Plan", href: "/plan" },
  { id: "rhythm", label: "Rhythm", href: "/rhythm" },
  { id: "me", label: "Me", href: "/me" },
] as const;

function activeTab(pathname: string): string {
  if (pathname.startsWith("/chats")) return "chats";
  if (pathname.startsWith("/plan")) return "plan";
  if (pathname.startsWith("/rhythm")) return "rhythm";
  if (pathname.startsWith("/me")) return "me";
  return "home";
}

const ICONS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V21H3z",
  chats: "M4 5h16v10H9l-5 4z",
  plan: "M5 4h14v16H5zM8 9h8M8 13h6",
  rhythm: "M4 12h4l2-5 3 10 2-5h5",
  me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
};

function Icon({ id }: { id: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[id]} />
    </svg>
  );
}

export function SideNav() {
  const pathname = usePathname();
  const active = activeTab(pathname);

  return (
    <nav aria-label="Main" className="side">
      <Link href="/home" style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 10px 20px", textDecoration: "none" }}>
        <Logo width={72} label="ally home" />
      </Link>

      {TABS.map((t) => (
        <Link key={t.id} href={t.href} className="side-link" aria-current={active === t.id ? "page" : undefined}>
          <Icon id={t.id} />
          {t.label}
        </Link>
      ))}

      <div style={{ flex: 1 }} />

      {/* Safety is always one tap away, from the main menu too (R-27). */}
      <Link href="/danger" className="danger" style={{ justifyContent: "flex-start", fontSize: 14 }}>
        I&apos;m in danger
      </Link>
    </nav>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  const active = activeTab(pathname);

  return (
    <nav aria-label="Main" className="bottom">
      {TABS.map((t) => (
        <Link key={t.id} href={t.href} className="bottom-link" aria-current={active === t.id ? "page" : undefined}>
          <span className="tick" />
          <Icon id={t.id} />
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
