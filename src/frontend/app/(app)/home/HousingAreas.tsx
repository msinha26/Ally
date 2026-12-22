"use client";

/* The housing corner's area list (PM 2026-12-20).
 *
 * Three things changed, and the first is the one that matters:
 *
 *   1. THE AREAS THE PERSON CHOSE COME FIRST, as a group. They used to be
 *      merged into one list and sorted purely by distance, so the five
 *      areas someone had actually picked in onboarding were scattered
 *      among forty they had never mentioned. Their own answer is the
 *      thing they are looking for, and it has to be at the top.
 *   2. Everything else follows under "Also explore", so the two kinds are
 *      never confused for one another. Both groups are nearest-first from
 *      the office / college / hospital, which is unchanged (PM 2026-12-08).
 *   3. The long tail PAGINATES at five. Forty-odd rows of identical shape
 *      is a wall, and the thing the person wants is in the first few.
 *
 * The pager sits on "Also explore" alone, never on the chosen areas: those
 * are the answer to the question and must not be one page-turn away. It is
 * the same ‹ 1 2 3 › control the learnings and questions lists use.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

export const AREAS_PAGE = 5;

export interface AreaRow {
  /** "" when the name did not resolve to an area record - a thin city
   *  list or a geocoder outage. The row still shows; only the distance
   *  and the per-area link need the record. */
  id: string;
  name: string;
  /** Straight-line metres from the office / college, or null. */
  metres: number | null;
  /** Farther than the 10 km they said they wanted. */
  beyond: boolean;
}

const approxKm = (m: number) => (m < 950 ? "under 1 km" : `${Math.round(m / 100) / 10} km`);

function Row({ row, preferredKm }: { row: AreaRow; preferredKm: number }) {
  return (
    <div className="row" style={{ fontSize: 14 }}>
      <span style={{ display: "flex", flexDirection: "column" }}>
        <span>{row.name}</span>
        {/* PM 2026-12-17: the distance note is SUBTEXT below the area
            name, never appended to the row label. */}
        {row.beyond && (
          <span className="muted" style={{ fontSize: 12.5 }}>
            further than the {preferredKm} km you wanted
          </span>
        )}
      </span>
      <span className="row" style={{ gap: 8 }}>
        {row.metres !== null && (
          <span className="muted" style={{ fontSize: 12.5 }}>≈ {approxKm(row.metres)}</span>
        )}
        {/* PM 2026-12-16: the housing corner keeps its per-area
            ask-locals link - only the curated rails lost theirs. */}
        <Link
          href={row.id ? `/ask?mode=housing&area=${row.id}` : "/ask?mode=housing"}
          style={{ fontSize: 13 }}
        >Ask locals</Link>
      </span>
    </div>
  );
}

export function HousingAreas({
  chosen, explore, preferredKm,
}: {
  chosen: AreaRow[];
  explore: AreaRow[];
  preferredKm: number;
}) {
  const [page, setPage] = useState(1);
  /* The list can shrink under the pager - a narrower cap, a thinner area
     list - so the page is clamped rather than trusted. */
  const totalPages = Math.max(1, Math.ceil(explore.length / AREAS_PAGE));
  const current = Math.min(page, totalPages);
  const visible = explore.slice((current - 1) * AREAS_PAGE, current * AREAS_PAGE);
  /* A new list is a new first page. */
  useEffect(() => { setPage(1); }, [explore.length]);

  return (
    <>
      {chosen.length > 0 && (
        <>
          <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
            {chosen.length === 1 ? "The area you chose" : "The areas you chose"}
          </span>
          {chosen.map((r) => <Row key={r.id || r.name} row={r} preferredKm={preferredKm} />)}
        </>
      )}

      {explore.length > 0 && (
        <>
          <span
            className="muted"
            style={{ fontSize: 12, fontWeight: 600, marginTop: chosen.length > 0 ? 6 : 0 }}
          >
            Also explore
            {totalPages > 1 && (
              <span style={{ fontWeight: 400 }}>
                {" "}· {explore.length} areas, nearest first
              </span>
            )}
          </span>
          {visible.map((r) => <Row key={r.id || r.name} row={r} preferredKm={preferredKm} />)}
          {totalPages > 1 && (
            <div
              className="pager"
              role="navigation"
              aria-label="More areas"
              style={{ display: "flex", gap: 6, alignItems: "center", alignSelf: "flex-start" }}
            >
              <button
                type="button"
                className="chip"
                style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
                disabled={current <= 1}
                aria-label="Previous page"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  className="chip"
                  aria-current={n === current ? "page" : undefined}
                  aria-label={`Page ${n}`}
                  style={{
                    minHeight: 32, fontSize: 13, padding: "0 10px",
                    fontWeight: n === current ? 700 : 400,
                    borderColor: n === current ? "var(--accent)" : "var(--border)",
                  }}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
                disabled={current >= totalPages}
                aria-label="Next page"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                ›
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
