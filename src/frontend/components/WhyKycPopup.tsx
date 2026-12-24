"use client";

/* PM 2026-12-24: clicking "Why KYC?" on the Settings KYC card opens a POPUP
   that says why Ally requires KYC - not a jump to another screen. The same
   explanation stays anchored at /verify#why for anyone who lands there
   directly; this is the in-place answer. */

import { useState } from "react";

export function WhyKycPopup() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="st-btn"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        Why KYC?
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Why Ally requires KYC"
          style={{
            position: "fixed", inset: 0, zIndex: 60, display: "flex",
            alignItems: "center", justifyContent: "center", padding: 16,
            background: "rgba(20, 16, 12, 0.45)",
          }}
          onClick={() => setOpen(false)}
        >
          <div
            className="card"
            style={{
              display: "flex", flexDirection: "column", gap: 12, width: "100%",
              maxWidth: 520, maxHeight: "86vh", overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2">Why Ally requires KYC</strong>
              <button
                type="button"
                className="chip"
                style={{ minHeight: 32, fontSize: 12 }}
                onClick={() => setOpen(false)}
                aria-label="Close the Why KYC popup"
              >
                ✕
              </button>
            </div>

            <strong className="h2">Why Ally asks for your ID</strong>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              Ally connects you with people you don&apos;t know yet: locals who answer your
              questions, and people you might meet. Checking everyone&apos;s government photo ID
              helps keep that safe, and confirms you&apos;re 18 or over.
            </p>

            <strong className="h2" style={{ marginTop: 6 }}>You have 14 days</strong>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              Start using Ally right away. Your profile will show &quot;Unverified&quot; until your ID is
              checked. If you haven&apos;t verified by the end of day 14, your account will be removed.
            </p>

            <strong className="h2" style={{ marginTop: 6 }}>IDs you can use</strong>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              Aadhaar card · Passport · Driving licence · Voter ID · PAN card
            </p>

            <strong className="h2" style={{ marginTop: 6 }}>How we protect it</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }} className="muted">
              <li>Your ID is encrypted and stored on servers in India.</li>
              <li>Only our verification check can read it. If that check fails, an Ally moderator may review it.</li>
              <li>Other members never see it, and it can&apos;t be downloaded from the app.</li>
              <li>If you delete your account, or it&apos;s removed, your ID is erased within 30 days.</li>
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
