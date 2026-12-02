/* The Lantern mark (item 28).

   Lanterns are the product's recognition unit — "you lit the way for someone
   who knew nobody here" — so the count reads better with the thing it counts
   beside it. Lifted from the mark in components/Logo.tsx.

   Decorative: the count is always present as text next to it. */

export function LanternIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 20"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "0 0 auto", display: "block" }}
    >
      {/* the handle */}
      <path
        d="M5.5 3.2a2.5 2.5 0 0 1 5 0"
        fill="none"
        stroke="var(--lantern, #e8a33d)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* the cap and base */}
      <rect x="4" y="3.6" width="8" height="1.8" rx="0.9" fill="var(--lantern, #e8a33d)" />
      <rect x="4.6" y="16.4" width="6.8" height="1.8" rx="0.9" fill="var(--lantern, #e8a33d)" />
      {/* the glass, and the flame inside it */}
      <path
        d="M4.2 5.4h7.6l1 9.2a1.4 1.4 0 0 1-1.4 1.8H4.6a1.4 1.4 0 0 1-1.4-1.8z"
        fill="var(--lantern-soft, #fdf0d9)"
        stroke="var(--lantern, #e8a33d)"
        strokeWidth="1.1"
      />
      <path
        d="M8 8.4c1.5 1.5 2.1 2.6 2.1 3.7a2.1 2.1 0 1 1-4.2 0c0-1.1.6-2.2 2.1-3.7z"
        fill="var(--lantern, #e8a33d)"
      />
    </svg>
  );
}
