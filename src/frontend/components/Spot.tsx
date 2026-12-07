/* Small drawn spots for the places a screen has nothing to show yet.
 *
 * PM 2026-12-07: "pls improve all the screens and make it consistent with
 * landing screen theme."
 *
 * The landing page's warmth now reaches every screen through the shell
 * (.app in globals.css). What was still cold was the EMPTY STATES: a bare
 * line of grey text is where a product feels least cared for, and it is
 * exactly where a newcomer lands first — no locals have joined their area
 * yet, no picks fit them yet, no feedback exists yet. Those are the moments
 * Ally is asking for patience, and they should look like the rest of it.
 *
 * Same rules as components/ArrivalScene.tsx, for the same reasons: drawn
 * here so there is no licence to hold, inline so there is no network
 * request, and built from the design tokens so a palette change carries
 * them along. Each is ~1 kB.
 *
 * Deliberately small and quiet. An empty state is not a poster — it sits
 * beside two lines of explanation and must not shout over them.
 *
 * There is no <EmptyState> here on purpose. components/States.tsx already
 * owns the shared states, and every screen already uses them; a second
 * empty-state component would have created exactly the inconsistency this
 * change exists to remove. Spot is a part, States composes it.
 */

type SpotName = "nobody" | "nothing" | "quiet";

/** A waving neighbour, for "no locals here yet". */
function Nobody() {
  return (
    <>
      <circle cx="60" cy="56" r="34" fill="var(--accent-soft)" />
      <path d="M44 92 l3 -26 h26 l3 26 z" fill="#2F3A52" />
      <rect x="41" y="40" width="38" height="34" rx="11" fill="#E8E2D6" />
      <circle cx="60" cy="28" r="13" fill="#C08457" />
      <path d="M47 25 a13 13 0 0 1 26 0 l3 16 q-16 6 -32 0z" fill="#241D1A" />
      {/* the raised hand: the whole point of the drawing */}
      <path d="M78 48 q13 -5 12 -18" stroke="#C08457" strokeWidth="7" strokeLinecap="round" fill="none" />
      <circle cx="90" cy="27" r="5.5" fill="#C08457" />
    </>
  );
}

/** An open, empty box, for "nothing fits you yet". */
function Nothing() {
  return (
    <>
      <circle cx="60" cy="56" r="34" fill="var(--accent-soft)" />
      <path d="M30 56 l12 -14 h36 l12 14 z" fill="#E0B88C" />
      <rect x="30" y="56" width="60" height="34" rx="4" fill="#D8A878" />
      <rect x="56" y="56" width="8" height="34" fill="#B9884F" opacity="0.7" />
      {/* the flaps, open — nothing in it yet */}
      <path d="M30 56 l-9 -13 21 -1z" fill="#CF9F6D" />
      <path d="M90 56 l9 -13 -21 -1z" fill="#CF9F6D" />
    </>
  );
}

/** A lantern, for "quiet for now" — Ally's own mark for patience. */
function Quiet() {
  return (
    <>
      <circle cx="60" cy="56" r="34" fill="var(--accent-soft)" />
      <circle cx="60" cy="54" r="21" fill="var(--lantern)" opacity="0.28" />
      <rect x="52" y="24" width="16" height="5" rx="2.5" fill="#C9A98C" />
      <path d="M54 29 h12 l7 26 q-13 7 -26 0z" fill="var(--lantern)" />
      <path d="M57 33 h6 l4 19 q-7 4 -14 0z" fill="#FFF6E8" opacity="0.75" />
      <rect x="55" y="55" width="10" height="5" rx="2" fill="#C9A98C" />
    </>
  );
}

const SPOTS: Record<SpotName, () => React.ReactElement> = {
  nobody: Nobody,
  nothing: Nothing,
  quiet: Quiet,
};

export function Spot({ name, size = 72 }: { name: SpotName; size?: number }) {
  const Draw = SPOTS[name];
  return (
    <svg
      viewBox="0 0 120 100"
      width={size}
      height={(size * 100) / 120}
      aria-hidden="true"
      focusable="false"
      style={{ display: "block", flex: "none" }}
    >
      <Draw />
    </svg>
  );
}
