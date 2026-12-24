/* PM 2026-12-24: the tab shell shows this instantly while the tapped
   screen's payload loads, so a tab switch never feels like a blank wait.
   The nav itself is part of the layout and stays rendered throughout. */
export default function Loading() {
  return (
    <div
      className="wrap mid"
      style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "40vh" }}
      role="status"
      aria-label="Loading"
    >
      <span className="muted" style={{ fontSize: 14 }}>Loading…</span>
    </div>
  );
}
