/* The Ally mark, lifted from the canvas artboards. Two lanterns beside the
   wordmark: Lanterns are the product's recognition unit, "you lit the way for
   someone" (PRD 4.4). */

export function Logo({ width = 76, label = "ally" }: { width?: number; label?: string }) {
  const height = Math.round((width * 36) / 76);
  return (
    <svg width={width} height={height} viewBox="0 0 76 36" role="img" aria-label={label}>
      <text x="0" y="28" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="800" fontSize="30" fill="#4A1A2C">a</text>
      <rect x="20" y="8" width="6" height="22" rx="3" fill="#D9708C" />
      <circle cx="23" cy="4" r="3" fill="#D9708C" />
      <rect x="30" y="12" width="6" height="18" rx="3" fill="#F2A541" />
      <circle cx="33" cy="8" r="3" fill="#F2A541" />
      <text x="39" y="28" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="800" fontSize="30" fill="#4A1A2C">y</text>
    </svg>
  );
}
