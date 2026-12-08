/* Coming back: a door you know, and a light left on.
 *
 * PM 2026-12-08: "Login screen when user clicks 'I ALREADY HAVE AN
 * ACCOUNT' should have similar look as landing page with similar graphic
 * or a slightly different one."
 *
 * The same hand as components/ArrivalScene.tsx - same 560x330 frame, same
 * design tokens, same drawn-not-photographed reason (no licence to hold,
 * no network request, and next.config.ts ships no remote images at all).
 * A COMPANION rather than a copy, because the two screens are different
 * moments and showing the same picture twice would say they are not:
 *
 *   Arrival  - the first hour. Boxes taped shut, nothing unpacked, a
 *              family stepping into a room that is not theirs yet.
 *   Return   - some weeks later. One person, no luggage, walking up to a
 *              door they know, with the lantern lit and the window warm
 *              because somebody left it on for them.
 *
 * That is what logging back in IS, and it is the promise the product
 * makes: by day 90 this city is somewhere you come home to. The boxes are
 * gone on purpose - seeing them again on the login screen would say the
 * last three months had not happened.
 *
 * Dusk, not daylight: the arrival scene is an afternoon, so an evening
 * reads as later the same story rather than the same scene recoloured.
 */

export function ReturnScene({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 560 330"
      role="img"
      aria-label="Someone walking up to a familiar door at dusk, with the porch lantern lit and the window glowing"
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      <defs>
        {/* Evening sky: the arrival's afternoon, hours later. */}
        <linearGradient id="rs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent-soft)" stopOpacity="0.85" />
          <stop offset="55%" stopColor="var(--lantern-soft)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--bg-to)" />
        </linearGradient>
        {/* The window, and the one thing the picture is about. */}
        <linearGradient id="rs-win" x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stopColor="#FFE9BE" />
          <stop offset="100%" stopColor="var(--lantern)" stopOpacity="0.9" />
        </linearGradient>
        <radialGradient id="rs-glow" cx="0.62" cy="0.42" r="0.5">
          <stop offset="0%" stopColor="var(--lantern)" stopOpacity="0.38" />
          <stop offset="100%" stopColor="var(--lantern)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="rs-path" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E8D3BE" />
          <stop offset="100%" stopColor="#D2B393" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="560" height="330" rx="20" fill="url(#rs-sky)" />

      {/* a few early stars, small enough to be atmosphere not decoration */}
      <circle cx="96" cy="46" r="2" fill="#fff" opacity="0.7" />
      <circle cx="150" cy="30" r="1.5" fill="#fff" opacity="0.5" />
      <circle cx="470" cy="38" r="1.8" fill="#fff" opacity="0.55" />

      {/* ---- the house. Plain and ordinary: this is a home, not a villa. */}
      <rect x="300" y="78" width="236" height="176" rx="10" fill="#EFDCC6" />
      <path d="M288 82 L418 22 L548 82 Z" fill="#C97B4E" />
      <rect x="300" y="78" width="236" height="6" fill="#B9884F" opacity="0.5" />

      {/* the lit window — the warmest thing in the frame */}
      <rect x="326" y="108" width="92" height="72" rx="6" fill="url(#rs-win)" />
      <rect x="326" y="108" width="92" height="72" rx="6" fill="none" stroke="#C9A98C" strokeWidth="3" />
      <line x1="372" y1="108" x2="372" y2="180" stroke="#C9A98C" strokeWidth="2.5" />
      <line x1="326" y1="144" x2="418" y2="144" stroke="#C9A98C" strokeWidth="2.5" />

      {/* the door, slightly ajar: expected, not surprised */}
      <rect x="452" y="140" width="62" height="114" rx="5" fill="#A8572F" />
      <rect x="458" y="148" width="50" height="98" rx="4" fill="#B9663B" />
      <circle cx="502" cy="198" r="3.5" fill="#F3D9A8" />

      {/* the porch lantern, lit */}
      <rect x="432" y="128" width="4" height="14" fill="#8A6A4C" />
      <path d="M426 142 h16 l5 20 q-13 6 -26 0z" fill="var(--lantern)" />
      <path d="M430 146 h8 l3 14 q-7 3 -14 0z" fill="#FFF6E8" opacity="0.8" />
      <ellipse cx="434" cy="170" rx="120" ry="78" fill="url(#rs-glow)" />

      {/* ---- the ground, and the path to the door ------------------- */}
      <rect x="0" y="252" width="560" height="78" fill="#D9C3A8" />
      <path d="M150 330 L250 254 L330 254 L300 330 Z" fill="url(#rs-path)" />
      <rect x="0" y="250" width="560" height="3" fill="#C9A98C" opacity="0.5" />

      {/* a plant by the step: the same one from the arrival, grown */}
      <path d="M520 252 l7 -34 h24 l7 34 z" fill="#C97B4E" />
      <path d="M532 218 c-20 -7 -26 -27 -23 -42 14 2 27 16 28 35z" fill="#6FA287" />
      <path d="M540 218 c19 -10 22 -32 17 -44 -14 4 -25 19 -25 38z" fill="#5C8C73" />

      {/* ---- one person, no luggage, already most of the way there --- */}
      <g>
        <path d="M232 252 l4 -46 h24 l4 46 z" fill="#2F3A52" />
        <rect x="228" y="152" width="42" height="56" rx="13" fill="var(--accent)" />
        <circle cx="249" cy="136" r="15" fill="#B9794F" />
        <path d="M234 132 a15 15 0 0 1 30 0 l3 18 q-18 7 -36 0z" fill="#241D1A" />
        {/* a hand raised towards the door, not waving at anyone */}
        <path d="M268 166 q16 -6 22 -20" stroke="#B9794F" strokeWidth="8" strokeLinecap="round" fill="none" />
      </g>

      {/* soft contact shadows, so nothing floats */}
      <ellipse cx="249" cy="254" rx="30" ry="6" fill="#A8845F" opacity="0.28" />
      <ellipse cx="418" cy="256" rx="120" ry="8" fill="#A8845F" opacity="0.16" />
    </svg>
  );
}
