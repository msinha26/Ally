/* The verification state as a small icon (the PM's rule): a filled green
   circle with a white check when verified, a grey outline circle when
   not. Never amber, never a word-only pill: the colour carries the state,
   the aria-label and the hover title carry the words, so a screen reader
   or a long-press says the same thing the colour shows. */

export function VerifyBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <svg
        width={16} height={16} viewBox="0 0 16 16"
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
      width={16} height={16} viewBox="0 0 16 16"
      role="img" aria-label="Not verified yet"
      style={{ flex: "0 0 auto", display: "inline-block" }}
    >
      <title>Not verified yet</title>
      <circle
        cx="8" cy="8" r="7" fill="none"
        stroke="#9aa0a6" strokeWidth="1.6" strokeDasharray="2.4 2"
      />
      <circle cx="8" cy="8" r="2.2" fill="#9aa0a6" />
    </svg>
  );
}
