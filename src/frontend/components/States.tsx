/* ===========================================================================
   Shared states — docs/specs/frontend-implementation.md section 4

   Built once and used everywhere, so the rules they carry hold on every screen.
   The important ones:

     Working          named and specific, never a bare spinner
     Empty            `action` is REQUIRED: every empty state offers a way out
     NotSure          "I'm not sure" plus Ask locals, after two checker failures
     NoLocals         does NOT render "Tell me when someone joins", because
                      that feature has no trigger, dedupe or expiry defined
     SupportResources replaces results, never accompanies them
   =========================================================================== */

import Link from "next/link";
import { Spot } from "./Spot";

export function Working({ label }: { label: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-live="polite">
      <span className="meta">{label}</span>
      <div className="skeleton" style={{ height: 64 }} />
      <div className="skeleton" style={{ height: 64, opacity: 0.8 }} />
      <div className="skeleton" style={{ height: 64, opacity: 0.6 }} />
    </div>
  );
}

/** `action` is required. An empty state with no way out is a dead end. */
export function Empty({
  title, body, action,
}: {
  title: string;
  body?: string;
  /** Optional: an empty state whose next step is already ON the screen
      should not send the person away from it (PM 2026-12-07, on the
      rhythm screen's "See what's for you"). */
  action?: { label: string; href: string };
}) {
  return (
    <div className="card flat state-card" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
      <div className="state-head">
        <Spot name="nothing" size={58} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <strong className="h2">{title}</strong>
          {body && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }} className="muted">{body}</p>}
        </div>
      </div>
      {action && (
        <Link href={action.href} className="btn2" style={{ alignSelf: "stretch" }}>{action.label}</Link>
      )}
    </div>
  );
}

/** After the checker fails twice. A first-class state, not an error toast. */
export function NotSure({ askLocalsHref }: { askLocalsHref: string }) {
  return (
    <div className="card state-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="state-head">
        <Spot name="quiet" size={58} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <strong className="h2">I&apos;m not sure</strong>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }} className="muted">
            I couldn&apos;t find anything I can back with a source I trust, so I&apos;d rather not
            guess. People who live there will know.
          </p>
        </div>
      </div>
      <Link href={askLocalsHref} className="btn">Ask locals instead</Link>
    </div>
  );
}

/**
 * Nobody fits within 20 km of the area asked about. Offers Ally's own answer
 * and housing sites where relevant.
 *
 * "Tell me when someone joins" is deliberately NOT here. PRD 7.5 lists it as
 * new and undefined, and HLD section 15 item 7 carries it: no trigger, no
 * dedupe rule, no expiry. A button that silently does nothing is worse than
 * its absence, because the person stops waiting for help that was never coming.
 */
export function NoLocals({
  areaName, housing, ownAnswerHref,
}: {
  areaName: string;
  housing?: boolean;
  ownAnswerHref?: string;
}) {
  return (
    <div className="card state-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="state-head">
        <Spot name="nobody" size={58} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <strong className="h2">No one near {areaName} has joined yet</strong>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }} className="muted">
            Ally is new in this area. Here is what I can do in the meantime.
          </p>
        </div>
      </div>

      {ownAnswerHref && (
        <Link href={ownAnswerHref} className="btn2">See what I found myself</Link>
      )}

      {housing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
          <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
            Credible places to search
          </strong>
          <a href="https://www.nobroker.in" target="_blank" rel="noreferrer">NoBroker</a>
          <a href="https://housing.com" target="_blank" rel="noreferrer">Housing.com</a>
          <a href="https://www.magicbricks.com" target="_blank" rel="noreferrer">MagicBricks</a>
          <span className="muted" style={{ fontSize: 12 }}>
            Ally never shows listings itself, and takes no commission.
          </span>
        </div>
      )}

      <span className="muted" style={{ fontSize: 12 }}>
        Try a wider area, or ask again in a few days.
      </span>
    </div>
  );
}

/**
 * Rendered IN PLACE OF results. Never alongside them: Ally does not suggest an
 * outing to someone who has signalled distress (PRD 8.3).
 */
export function SupportResources({
  message, helplines,
}: {
  message: string;
  helplines: Array<{ name: string; number: string }>;
}) {
  return (
    <div className="card" style={{ borderColor: "var(--danger-border)", display: "flex", flexDirection: "column", gap: 14 }}>
      <strong className="h2">You don&apos;t have to handle this on your own</strong>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>{message}</p>

      {helplines.map((h) => (
        <a key={h.number} href={`tel:${h.number}`} className="btn" style={{ fontSize: 16 }}>
          {h.name} · {h.number}
        </a>
      ))}

      <span className="muted" style={{ fontSize: 12 }}>
        Tele-MANAS is free, confidential, and available in many languages.
      </span>
    </div>
  );
}

export function TryAgain({ what, retryHref }: { what: string; retryHref: string }) {
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong className="h2">Ally can&apos;t {what} right now</strong>
      <p style={{ margin: 0, fontSize: 14 }} className="muted">
        Something on my side is slow. I&apos;d rather say so than show you a guess.
      </p>
      <Link href={retryHref} className="btn2">Try again</Link>
    </div>
  );
}
