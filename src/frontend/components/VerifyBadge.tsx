/* The verification state as an icon beside the name (the PM's rule,
   re-read 2026-12-03: "verified / unverified icon must be shown next to
   the name and should be visible enough"; PM rule 2026-12-09, verbatim:
   "Verified profile icon - blue, unverified profile icon- gray. Place
   the icons next to the user's name"). Two rosette seals, 20px, not 16:

   - VERIFIED: a BLUE rosette seal with a white check.
   - NOT VERIFIED: a GRAY rosette seal with a gray question mark.

   The colour carries the state, the aria-label and the hover title carry
   the words, so a screen reader or a long-press says the same thing the
   colour shows. The rosette is drawn, never a font or an emoji, so it
   renders the same on every device. */

/* A rosette seal: twelve soft points around a circle, the shape of the
   badge the PM herself screenshotted. */
function sealPath(cx: number, cy: number, r: number, points = 12): string {
  const step = (Math.PI * 2) / points;
  const parts: string[] = [];
  for (let i = 0; i <= points; i++) {
    const a = (i % points) * step - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.84;
    parts.push(`${i === 0 ? "M" : "L"}${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)}`);
  }
  return `${parts.join(" ")} Z`;
}

const SEAL = sealPath(10, 10, 9.6);
const VERIFIED_BLUE = "#2563eb";
const SEAL_GRAY = "#c9cfd9";
const MARK_GRAY = "#5f6877";

export function VerifyBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <svg
        width={20} height={20} viewBox="0 0 20 20"
        role="img" aria-label="Verified"
        style={{ flex: "0 0 auto", display: "inline-block" }}
      >
        <title>Verified</title>
        <path d={SEAL} fill={VERIFIED_BLUE} />
        <path
          d="M5.4 10.3l3 3 6.2-6.6"
          fill="none" stroke="#fff" strokeWidth="2.1"
          strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      width={20} height={20} viewBox="0 0 20 20"
      role="img" aria-label="Unverified Profile"
      style={{ flex: "0 0 auto", display: "inline-block" }}
    >
      <title>Unverified Profile</title>
      <path d={SEAL} fill={SEAL_GRAY} />
      {/* The question mark is drawn, never typed, so it cannot drift with
          the font stack. */}
      <path
        d="M7.7 7.6a2.4 2.4 0 0 1 4.7.6c0 1.5-2.3 1.9-2.3 3.4"
        fill="none" stroke={MARK_GRAY} strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round"
      />
      <circle cx="10.1" cy="14.6" r="1.1" fill={MARK_GRAY} />
    </svg>
  );
}
