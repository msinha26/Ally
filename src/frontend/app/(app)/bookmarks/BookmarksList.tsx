"use client";

/* The bookmark list with its pager. The screen paginates after FIVE
   bookmarks (‹ 1 2 3 ›, the same control the learnings, questions and
   housing-areas lists use), newest bookmark first - the rows arrive
   already sorted that way from bookmarkRows/savedPicks. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { feedbackAction } from "@/lib/actions";
import { stamp } from "@/lib/when";
import { SourceLink } from "@/components/Trust";
import { formatDistance, formatTravel, type TravelMode } from "@/lib/format";
import { BookmarkNote } from "./BookmarkNote";
import { SavingNote } from "@/components/SavingNote";
import type { Source } from "@/lib/types";

export const BOOKMARKS_PAGE = 5;

export interface BookmarkItem {
  pickId: string;
  name: string;
  /** The place's own categories, the way the curation card shows them. */
  categories: string[];
  placeId: string | null;
  at: string;
  note: string | null;
  /** The curation card's own facts, flattened so a client component can
      render them; null when the pick row is gone. */
  pick: {
    reason: string;
    distanceM: number;
    travelTimeS: number | null;
    travelMode: TravelMode | null;
    travelTimeEstimated: boolean;
    source: Source;
    whyItFits: string[];
  } | null;
}

function BookmarkCard({ item }: { item: BookmarkItem }) {
  const { pick } = item;
  const at = item.at ? item.at : null;
  return (
    <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
        {item.placeId ? (
          <Link href={`/picks/${item.placeId}?from=bookmarks`} style={{ textDecoration: "none", color: "var(--ink)" }}>
            <strong className="h2" style={{ fontSize: 15 }}>{item.name}</strong>
          </Link>
        ) : (
          <strong className="h2" style={{ fontSize: 15 }}>{item.name}</strong>
        )}
        {/* Delete = the bookmark icon again, filled; the same toggle
            resets the icon on the curation card too. PM 2026-12-26: on the
            bookmark screen its hover text says what it does here -
            "Bookmarked. Tap to unbookmark", never "Save". */}
        <form action={feedbackAction} style={{ marginLeft: "auto", display: "inline-flex" }}>
          {/* PM 2026-12-27: tapping the bookmark icon to unbookmark shows the
              same 3-row card while the removal runs - row 1 animated Ally,
              row 2 "We are removing the bookmarked item." */}
          <SavingNote heading="We are removing the bookmarked item." sub="Hang on - this takes a few seconds." />
          <input type="hidden" name="pickId" value={item.pickId} />
          <input type="hidden" name="action" value="unsave" />
          <input type="hidden" name="back" value="/bookmarks" />
          <button
            type="submit"
            title="Bookmarked. Tap to unbookmark"
            aria-label={`Bookmarked. Tap to unbookmark ${item.name}`}
            style={{
              font: "inherit", border: "none", background: "none", cursor: "pointer",
              color: "var(--lantern-ink)", padding: "4px 2px", lineHeight: 1,
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"
              fill="currentColor" stroke="currentColor" strokeWidth="2">
              <path d="M6 3h12v18l-6-4-6 4z" />
            </svg>
          </button>
        </form>
      </div>
      {pick && (
        <>
          {/* The card's own line: why this place, straight from the
              curation card's reason. */}
          <span className="meta" style={{ display: "block", fontSize: 12.5 }}>
            {item.categories.length > 0 && <>{item.categories.slice(0, 2).join(" · ")} · </>}
            {pick.reason}
          </span>
          {pick.whyItFits.length > 0 && (
            <span className="meta" style={{ fontSize: 12, color: "var(--accent-deep)" }}>
              {pick.whyItFits.slice(0, 2).join(" · ")}
            </span>
          )}
          <div style={{ borderTop: "1px solid var(--border)" }} />
          <span className="meta" style={{ display: "block", fontSize: 12 }}>
            {formatDistance(pick.distanceM)}
            {pick.travelTimeS ? ` · ${formatTravel(pick.travelTimeS, pick.travelMode, pick.travelTimeEstimated)}` : ""}
          </span>
          <span className="row" style={{ gap: 8, alignItems: "baseline" }}>
            <SourceLink source={pick.source} />
            <span className="muted" style={{ fontSize: 12 }}>
              · Bookmarked on {at ? stamp(at) : "-"}
            </span>
          </span>
        </>
      )}
      {!pick && (
        <span className="muted" style={{ fontSize: 12 }}>
          Bookmarked on {at ? stamp(at) : "-"}
        </span>
      )}
      {/* The note: a pin that opens the textbox with Save. */}
      <BookmarkNote pickId={item.pickId} note={item.note} back="/bookmarks" />
    </div>
  );
}

export function BookmarksList({ items }: { items: BookmarkItem[] }) {
  const [page, setPage] = useState(1);
  /* The list can shrink under the pager - an unsave on page 3 - so the
     page is clamped rather than trusted. */
  const totalPages = Math.max(1, Math.ceil(items.length / BOOKMARKS_PAGE));
  const current = Math.min(page, totalPages);
  const visible = items.slice((current - 1) * BOOKMARKS_PAGE, current * BOOKMARKS_PAGE);
  /* A new list is a new first page. */
  useEffect(() => { setPage(1); }, [items.length]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {visible.map((item) => (
        <BookmarkCard key={item.pickId} item={item} />
      ))}
      {totalPages > 1 && (
        <div
          className="pager"
          role="navigation"
          aria-label="More bookmarks"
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
    </div>
  );
}
