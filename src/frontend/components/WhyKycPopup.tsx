"use client";

/* PM 2026-12-24: clicking "Why KYC?" on the Settings KYC card opens a POPUP
   that says why Ally requires KYC - not a jump to another screen. The same
   explanation stays anchored at /verify#why for anyone who lands there
   directly; this is the in-place answer. */

import { useState } from "react";

const DOCS = ["Aadhaar card", "Passport", "Driving licence", "Voter ID", "PAN card"];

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

            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              Ally connects you with strangers nearby - locals who answer questions, people you
              might meet. Everyone verifying a government photo ID is what makes that reasonable,
              and the check also confirms you&apos;re 18 or over.
            </p>

            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              You verify within 14 days of signing up. Until then your profile shows an
              unverified badge; nothing else is locked. After day 14 the account is removed.
            </p>

            <strong className="h2" style={{ marginTop: 6 }}>Which IDs work</strong>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {DOCS.map((d) => <span key={d} className="pill pill-neutral">{d}</span>)}
            </div>

            <strong className="h2" style={{ marginTop: 6 }}>How it&apos;s stored</strong>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }} className="muted">
              Encrypted, on servers in India, readable only by the verification check and, if a
              check fails, by a moderator. You can&apos;t download it back, and no other member
              ever sees it. It is deleted when your account is.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
