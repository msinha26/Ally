"use client";

/* ===========================================================================
   Connecting Gmail and Google Calendar.

   PM 2026-12-08, verbatim: "Remove connect with Whatapp from the UI in
   setting screen. Only gmail and calendar connect will be shown. keep the
   bakend Whatsapp integration code intact." The WhatsApp row is gone from
   this section: the settings screen offers exactly two connections, Gmail
   and Google Calendar. The WhatsApp integration code is untouched (the
   store's connectChannel/disconnectChannel, the channel plumbing, the
   check-in channels): nothing was deleted behind this screen, the row
   simply stopped rendering, the same way the per-question mic button was
   removed while the STT backend stayed whole (2026-12-08).

   Ally reaches out first, for people who won't open the app and ask
   (PRD Journey 7). It cannot do that until it has a channel, so the prompt
   asks for one in the same way the verification item does: visible,
   dismissible in effect because it blocks nothing, and gone once done.

   SEPARATE GRANTS. Connecting Gmail never implies the calendar (PRD 8.7).
   The calendar is listed last and marked optional, because Ally reads
   nothing from it and only writes a rhythm slot after a further yes,
   per write.

   The verification item is the only thing that blinks. A second blinking card
   would turn an alert into wallpaper, so this one is steady.
   =========================================================================== */

import { useState } from "react";
import Link from "next/link";
import { connectChannelAction, disconnectChannelAction } from "@/lib/actions";

export type ConnectionKey = "whatsapp" | "email" | "googleCalendar";

export interface ConnectionsView {
  whatsapp: { connected: boolean; numberHint: string | null };
  email: { connected: boolean; address: string | null };
  googleCalendar: { connected: boolean };
}

const META: Record<ConnectionKey, { name: string; what: string; optional?: boolean }> = {
  whatsapp: {
    name: "WhatsApp",
    what: "Daily and weekly check-ins, and a reminder before each rhythm slot. Reply stop any time and it stops at once.",
  },
  email: {
    name: "Email",
    what: "The same check-ins, and anything about your account. No marketing, and nothing that tracks whether you opened it.",
  },
  googleCalendar: {
    name: "Google Calendar",
    what: "One repeating event per rhythm slot, written only when you say so, each time. Ally reads nothing from your calendar.",
    optional: true,
  },
};

/* ------------------------------------------------------- the Home prompt -- */

export function ConnectPrompt({ missing }: { missing: ConnectionKey[] }) {
  const needed = missing.filter((k) => !META[k].optional);
  if (missing.length === 0) return null;

  const headline =
    needed.length > 0
      ? "Ally can't reach you yet"
      : "One optional connection left";

  const body =
    needed.length > 0
      ? `Check-ins are how Ally helps people who won't open the app and ask. Connect ${needed
          .map((k) => META[k].name)
          .join(" or ")} and it can start.`
      : "Connect Google Calendar and your rhythm slots turn into repeating events with reminders.";

  return (
    <Link
      href="/settings#connections"
      className="card flat"
      style={{
        display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
        textDecoration: "none", color: "var(--ink)",
        borderColor: needed.length > 0 ? "var(--accent)" : "var(--border)",
      }}
    >
      <span style={{ fontSize: 14 }}>
        <strong style={{ display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
          {headline}
        </strong>
        <span className="muted" style={{ fontSize: 13 }}>{body}</span>
      </span>
      <span className={needed.length > 0 ? "pill pill-warn" : "pill pill-neutral"}>Connect</span>
    </Link>
  );
}

/* --------------------------------------------------- the full Me section -- */

export function ConnectionsSection({
  connections,
}: {
  connections: ConnectionsView;
  /** Something here is still waiting on the person. Marked on the section
      itself (PM 2026-12-07) rather than in a list above it that named the
      same things over again. */
}) {
  return (
    <div id="connections" className="card flat" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
        <strong className="h2">How Ally reaches you</strong>
        <span className="muted" style={{ fontSize: 12 }}>each one separate</span>
        {/* PM 2026-12-17: the PENDING badge is removed from this header. */}
      </div>

      {/* PM 2026-12-08: no WhatsApp row here - "Only gmail and calendar
          connect will be shown." The settings screen offers exactly two
          connections. */}
      <Row
        keyName="email"
        connected={connections.email.connected}
        detail={connections.email.address}
      />
      <Row
        keyName="googleCalendar"
        connected={connections.googleCalendar.connected}
        detail={null}
      />

      <span className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
        Your email address is never shown to another member. Contact between people
        happens in chat on Ally, and only you can share your own details. Turning one of these off never
        turns off another, and Ally always keeps the in-app version of your check-ins.
      </span>
    </div>
  );
}

function Row({
  keyName, connected, detail,
}: {
  keyName: ConnectionKey;
  connected: boolean;
  detail: string | null;
}) {
  const [open, setOpen] = useState(false);
  const meta = META[keyName];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 12, borderBottom: "1px solid var(--border)" }}>
      <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
        <span style={{ minWidth: 0 }}>
          <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 15 }}>
            {meta.name}
          </strong>
          {meta.optional && <span className="pill pill-neutral" style={{ marginLeft: 8 }}>Optional</span>}
          <span className="muted" style={{ display: "block", fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>
            {meta.what}
          </span>
          {connected && detail && (
            <span className="meta" style={{ display: "block", marginTop: 4 }}>Connected as {detail}</span>
          )}
        </span>
        {/* PM 2026-12-16: the pill says the connection's own words -
            "Connected" when it is, "Pending" when it is not - not a
            generic On/Off. */}
        {/* PM 2026-12-17: "Pending" here is the SAME warn color as the KYC
            Pending pill - one color for one state across the settings screen. */}
        <span className={connected ? "pill pill-safe" : "pill pill-warn"}>
          {connected ? "Connected" : "Pending"}
        </span>
      </div>

      {connected ? (
        <form action={disconnectChannelAction}>
          <input type="hidden" name="key" value={keyName} />
          <button type="submit" className="btn2" style={{ width: "100%" }}>
            Disconnect {meta.name}
          </button>
        </form>
      ) : keyName === "googleCalendar" ? (
        <form action={connectChannelAction}>
          <input type="hidden" name="key" value={keyName} />
          <button type="submit" className="btn2" style={{ width: "100%" }}>
            Connect Google Calendar
          </button>
        </form>
      ) : !open ? (
        <button type="button" className="btn" onClick={() => setOpen(true)} style={{ width: "100%" }}>
          Connect {meta.name}
        </button>
      ) : (
        <form action={connectChannelAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input type="hidden" name="key" value={keyName} />
          <label className="field">
            {keyName === "whatsapp" ? "Your WhatsApp number" : "Your email address"}
            <input
              className="input"
              name="value"
              type={keyName === "whatsapp" ? "tel" : "email"}
              inputMode={keyName === "whatsapp" ? "tel" : "email"}
              placeholder={keyName === "whatsapp" ? "+91 98765 43210" : "name@email.com"}
              required
            />
            <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
              {keyName === "whatsapp"
                ? "Never shown to another member. Ally messages you on the official WhatsApp Business Platform, and stop means stop."
                : "Used for check-ins and anything about your account. No marketing, and nothing that tracks whether you opened it."}
            </span>
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn" style={{ flex: 1 }}>Connect</button>
          </div>
        </form>
      )}
    </div>
  );
}
