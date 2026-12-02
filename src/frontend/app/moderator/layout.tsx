/* The moderator shell (item 22).

   A user never sees this console and is never told it exists: the gate answers
   404, not 403. The role is derived from the account's email at every request
   (items 23 to 25), so there is nothing a client can send to get in here.

   No user tabs: a moderator session has no Home, Chats, Plan, Rhythm, Reports
   or Settings. */

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { mayUseModeratorConsole } from "@/lib/rules";
import { Logo } from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function ModeratorLayout({ children }: { children: React.ReactNode }) {
  const { account, role } = await requireUser();
  if (!mayUseModeratorConsole(role)) notFound();

  return (
    <div className="app">
      <main className="main">
        <div
          className="row"
          style={{ marginBottom: 14, paddingBottom: 12, borderBottom: "1px solid var(--border)" }}
        >
          <Link href="/moderator" style={{ display: "flex", alignItems: "center", textDecoration: "none" }}>
            <Logo width={64} label="Ally moderator console" />
          </Link>
          <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="pill pill-neutral">Moderator · {account.email}</span>
            <form action="/logout" method="post">
              <button type="submit" className="chip" style={{ minHeight: 36 }}>Sign out</button>
            </form>
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
