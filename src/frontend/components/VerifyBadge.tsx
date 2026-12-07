/* The verification state as an icon beside the name (the PM's rule,
   re-read 2026-12-03: "verified / unverified icon must be shown next to
   the name and should be visible enough"): a filled green circle with a
   white check when verified; a clear OUTLINED circle with a hollow
   centre when not - 20px, not 16, with a soft backing so it holds its
   place beside a name instead of dissolving into it. Never amber, never
   a word-only pill: the colour carries the state, the aria-label and
   the hover title carry the words, so a screen reader or a long-press
   says the same thing the colour shows. */

export function VerifyBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <svg
        width={20} height={20} viewBox="0 0 16 16"
        role="img" aria-label="Verified"
        style={{ flex: "0 0 auto", display: "inline-block" }}
      >
        <title>Verified</title>
        <circle cx="8" cy="8" r="8" fill="#17603f" />
        <path
          d="M4.5 8.2l2.3 2.3 4.7-4.9"
          fill="none" stroke="#fff" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      width={20} height={20} viewBox="0 0 16 16"
      role="img" aria-label="Not verified yet"
      style={{ flex: "0 0 auto", display: "inline-block" }}
    >
      <title>Not verified yet</title>
      {/* A soft backing disc first, so the outline reads as a shape on
          the page instead of a faint ring of dots. */}
      <circle cx="8" cy="8" r="8" fill="var(--neutral-bg)" />
      <circle
        cx="8" cy="8" r="6.2" fill="#fff"
        stroke="var(--ink-muted)" strokeWidth="1.8"
      />
      <circle cx="8" cy="8" r="2.4" fill="none" stroke="var(--ink-muted)" strokeWidth="1.6" />
    </svg>
  );
}
