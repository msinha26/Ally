/* The arrival: a family stepping into a home that is not theirs yet.
 *
 * PM 2026-12-07: "the image to be created MUST look warm, signal that people
 * moved to another city. It will be good if boxes, luggage is shown too to
 * signal that people moved to new city" — and, asked directly, "I don't have
 * license of images."
 *
 * So this is DRAWN, not photographed. That is not a compromise, it is the
 * only honest option here and it happens to suit the app:
 *
 *   - No licence to hold. Every path below is authored for this repo.
 *   - No network request, no layout shift, ~4 kB inline. next.config.ts
 *     already declares `images: { remotePatterns: [] }` — the app ships no
 *     remote images at all, and a stock photo would have been the first.
 *   - It themes. The scene is built from the design tokens, so it warms and
 *     cools with the rest of the app instead of sitting on top of it as a
 *     rectangle that only works in one mode.
 *
 * The view is from behind, three-quarters, the way the reference photograph
 * was framed. That is deliberate: a face in an illustration is a specific
 * person, and whoever is looking at this screen should be able to be the
 * family in it. Warm mid-brown skin, everyday clothes, a child half-running
 * ahead — the first minute in a new home, boxes still taped shut.
 */

export function ArrivalScene({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 560 330"
      role="img"
      aria-label="A family arriving in a new home, with moving boxes and a suitcase"
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      <defs>
        {/* Afternoon light through the window — the whole warmth of the
            scene hangs off this one gradient. */}
        <linearGradient id="as-sun" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0%" stopColor="var(--lantern)" stopOpacity="0.55" />
          <stop offset="60%" stopColor="var(--accent)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="as-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent-soft)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--bg-to)" />
        </linearGradient>
        <linearGradient id="as-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E8D3BE" />
          <stop offset="100%" stopColor="#D8BC9F" />
        </linearGradient>
        <radialGradient id="as-glow" cx="0.78" cy="0.34" r="0.55">
          <stop offset="0%" stopColor="var(--lantern)" stopOpacity="0.32" />
          <stop offset="100%" stopColor="var(--lantern)" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* ---- the room. The horizon sits low so the figures stand ON the
           floor rather than in a band of empty colour below them. ------ */}
      <rect x="0" y="0" width="560" height="330" rx="20" fill="url(#as-wall)" />
      <rect x="0" y="252" width="560" height="78" fill="url(#as-floor)" />
      <rect x="0" y="250" width="560" height="3" fill="#C9A98C" opacity="0.55" />

      <rect x="398" y="36" width="132" height="178" rx="10" fill="#FFF6E8" />
      <rect x="398" y="36" width="132" height="178" rx="10" fill="url(#as-sun)" />
      <rect x="398" y="36" width="132" height="178" rx="10" fill="none" stroke="#C9A98C" strokeWidth="3" />
      <line x1="464" y1="36" x2="464" y2="214" stroke="#C9A98C" strokeWidth="2.5" />
      <line x1="398" y1="125" x2="530" y2="125" stroke="#C9A98C" strokeWidth="2.5" />
      <path d="M410 252 L520 252 L556 330 L372 330 Z" fill="var(--lantern)" opacity="0.14" />
      <ellipse cx="470" cy="214" rx="190" ry="130" fill="url(#as-glow)" />

      {/* a plant, because a home starts the moment something living is in it */}
      <path d="M38 252 l9 -40 h28 l9 40 z" fill="#C97B4E" />
      <path d="M52 212 c-24 -8 -31 -31 -27 -48 16 2 31 18 33 40z" fill="#6FA287" />
      <path d="M60 212 c22 -11 26 -37 20 -51 -16 4 -29 22 -29 44z" fill="#5C8C73" />
      <path d="M57 214 c2 -24 -6 -46 -6 -46 s15 17 15 46z" fill="#7FB098" />

      {/* ---- the boxes, still taped shut ------------------------------- */}
      <rect x="96" y="186" width="84" height="66" rx="5" fill="#D8A878" />
      <rect x="96" y="186" width="84" height="19" rx="5" fill="#C7945F" />
      <rect x="132" y="186" width="9" height="66" fill="#B9884F" opacity="0.85" />

      <rect x="108" y="128" width="62" height="58" rx="5" fill="#E0B88C" />
      <rect x="108" y="128" width="62" height="16" rx="5" fill="#CF9F6D" />
      <rect x="135" y="128" width="8" height="58" fill="#BE8C56" opacity="0.8" />

      <rect x="186" y="206" width="56" height="46" rx="5" fill="#E6C49C" />
      <rect x="186" y="206" width="56" height="13" rx="5" fill="#D3AC7D" />
      <rect x="209" y="206" width="7" height="46" fill="#C39A69" opacity="0.8" />

      {/* ---- the adult carrying the last box --------------------------- */}
      <g>
        <path d="M262 252 l3 -52 h26 l3 52 z" fill="#2F3A52" />
        <rect x="256" y="150" width="44" height="54" rx="13" fill="#E8E2D6" />
        <circle cx="278" cy="134" r="16" fill="#B9794F" />
        <path d="M262 130 a16 16 0 0 1 32 0 c-6 -8 -26 -8 -32 0z" fill="#2A2320" />
        {/* the box is held OUT, clear of the body, so it reads as carried */}
        <rect x="226" y="162" width="40" height="34" rx="5" fill="#D8A878" />
        <rect x="226" y="162" width="40" height="10" rx="5" fill="#C7945F" />
        <path d="M258 166 q-12 2 -14 14" stroke="#B9794F" strokeWidth="9" strokeLinecap="round" fill="none" />
      </g>

      {/* ---- the suitcase, standing clear between the two adults ------- */}
      <rect x="312" y="190" width="52" height="62" rx="8" fill="#51607A" />
      <rect x="319" y="198" width="38" height="46" rx="5" fill="#5E7090" opacity="0.75" />
      <rect x="332" y="164" width="11" height="27" rx="4" fill="#9AA6B8" />
      <rect x="321" y="160" width="33" height="7" rx="3.5" fill="#9AA6B8" />
      <circle cx="321" cy="254" r="6" fill="#364054" />
      <circle cx="356" cy="254" r="6" fill="#364054" />

      {/* ---- the adult with the trolley handle ------------------------- */}
      <g>
        <path d="M376 252 l5 -56 h27 l2 56 z" fill="#E8E2D6" />
        <rect x="372" y="146" width="45" height="56" rx="13" fill="#2F3A52" />
        <circle cx="394" cy="129" r="16" fill="#C08457" />
        <path d="M378 125 a16 16 0 0 1 32 0 l4 40 q-20 7 -40 0z" fill="#241D1A" />
        {/* her hand reaches back to the suitcase handle */}
        <path d="M374 168 q-22 -2 -30 -6" stroke="#C08457" strokeWidth="9" strokeLinecap="round" fill="none" />
      </g>

      {/* ---- the child, already running ahead into the light ----------- */}
      <g>
        <path d="M452 252 l4 -32 h19 l4 32 z" fill="#FFFFFF" />
        <rect x="450" y="186" width="29" height="40" rx="11" fill="var(--accent)" />
        <circle cx="464" cy="174" r="12.5" fill="#C9875A" />
        <path d="M452 171 a12.5 12.5 0 0 1 25 0 l3 21 q-15 6 -31 0z" fill="#2A2320" />
        <path d="M479 196 q13 -2 15 -13" stroke="#C9875A" strokeWidth="7" strokeLinecap="round" fill="none" />
      </g>

      {/* soft contact shadows, so nothing floats */}
      <ellipse cx="138" cy="254" rx="48" ry="6" fill="#B08E6E" opacity="0.22" />
      <ellipse cx="214" cy="254" rx="30" ry="5" fill="#B08E6E" opacity="0.20" />
      <ellipse cx="278" cy="254" rx="32" ry="6" fill="#B08E6E" opacity="0.28" />
      <ellipse cx="338" cy="256" rx="30" ry="5" fill="#B08E6E" opacity="0.22" />
      <ellipse cx="394" cy="254" rx="31" ry="6" fill="#B08E6E" opacity="0.26" />
      <ellipse cx="465" cy="254" rx="21" ry="5" fill="#B08E6E" opacity="0.22" />
    </svg>
  );
}
