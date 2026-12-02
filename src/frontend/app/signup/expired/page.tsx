/* A confirmation link that didn't work (item 1).

   Three ways it can fail, and the screen says which, because "try again" is
   useless advice when the real answer is "you're already confirmed, log in". */

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { resendAction } from "@/lib/actions";

const MESSAGE: Record<string, string> = {
  invalid: "That link isn't one of ours, or a newer one has replaced it.",
  expired: "That link has expired. They last 48 hours.",
  used: "That link has already been used, so your address is confirmed. Log in and you're in.",
};

export default async function ConfirmFailedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const used = reason === "used";

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 16, paddingTop: 8 }}>
          <Logo width={72} />
          <h1 className="h1" style={{ fontSize: 28 }}>
            {used ? "You're already confirmed" : "That link didn't work"}
          </h1>

          <div role="alert" className={used ? "notice notice-info" : "notice notice-warn"}>
            {MESSAGE[reason ?? "invalid"] ?? MESSAGE.invalid}
          </div>

          {used ? (
            <Link href="/login" className="btn">Log in</Link>
          ) : (
            <form action={resendAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label className="field">
                Your email
                <input type="email" name="email" className="input" placeholder="name@email.com" required />
              </label>
              <button type="submit" className="btn">Send me a new link</button>
            </form>
          )}

          <Link href="/login" style={{ fontSize: 13, textAlign: "center" }}>
            Log in instead
          </Link>
        </div>
      </main>
    </div>
  );
}
