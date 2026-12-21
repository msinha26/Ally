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
  /* PM 2026-12-21: the .st- scope, so this card matches the summary card
     above it and the check-in, helper and delete cards below it. The two
     rows, their grants and their actions are unchanged. */
  return (
    <div id="connections" className="st-card">
      <div className="st-head">
        <strong className="st-title">How Ally reaches you</strong>
        <span className="st-meta">each one separate</span>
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

      <p className="st-foot">
        Your email address is never shown to another member. Contact between people
        happens in chat on Ally, and only you can share your own details. Turning one of these off never
        turns off another, and Ally always keeps the in-app version of your check-ins.
      </p>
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
    <div className="st-channel">
      <div className="st-channel-head">
        <span className="st-channel-names">
          <strong className="st-label">{meta.name}</strong>
          {meta.optional && <span className="st-pill st-pill-plain">Optional</span>}
        </span>
        {/* PM 2026-12-16: the pill says the connection's own words -
            "Connected" when it is, "Pending" when it is not - not a
            generic On/Off. */}
        {/* PM 2026-12-17: "Pending" here is the SAME warn color as the KYC
            Pending pill - one color for one state across the settings screen. */}
        <span className={connected ? "st-pill st-pill-green" : "st-pill st-pill-amber"}>
          {connected ? "Connected" : "Pending"}
        </span>
      </div>

      <p className="st-channel-copy">{meta.what}</p>
      {connected && detail && (
        <p className="st-channel-account">Connected as {detail}</p>
      )}

      {connected ? (
        <form action={disconnectChannelAction}>
          <input type="hidden" name="key" value={keyName} />
          <button type="submit" className="st-btn">
            Disconnect {meta.name}
          </button>
        </form>
      ) : keyName === "googleCalendar" ? (
        <form action={connectChannelAction}>
          <input type="hidden" name="key" value={keyName} />
          <button type="submit" className="st-btn">
            Connect Google Calendar
          </button>
        </form>
      ) : !open ? (
        <button type="button" className="st-btn st-btn-dark" onClick={() => setOpen(true)}>
          Connect {meta.name}
        </button>
      ) : (
        <form action={connectChannelAction} className="st-field">
          <input type="hidden" name="key" value={keyName} />
          <label className="st-field">
            <span className="st-label">
              {keyName === "whatsapp" ? "Your WhatsApp number" : "Your email address"}
            </span>
            <span className="st-shell">
              <input
                className="st-input"
                name="value"
                type={keyName === "whatsapp" ? "tel" : "email"}
                inputMode={keyName === "whatsapp" ? "tel" : "email"}
                placeholder={keyName === "whatsapp" ? "+91 98765 43210" : "name@email.com"}
                required
              />
            </span>
            <span className="st-help">
              {keyName === "whatsapp"
                ? "Never shown to another member. Ally messages you on the official WhatsApp Business Platform, and stop means stop."
                : "Used for check-ins and anything about your account. No marketing, and nothing that tracks whether you opened it."}
            </span>
          </label>
          <div className="st-btn-row">
            <button type="button" className="st-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="st-btn st-btn-dark">Connect</button>
          </div>
        </form>
      )}
    </div>
  );
}
