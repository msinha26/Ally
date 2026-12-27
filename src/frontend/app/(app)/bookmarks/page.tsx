/* S14b - Bookmarks (PM 2026-12-16: split from Rhythm into its own tab).

   Everything bookmarked on the curation cards lands here the moment it is
   bookmarked (the bookmark is place-keyed, so a rebuilt list keeps it).
   Each row shows the bookmarked date and an editable note ("why I saved
   this"). Delete is the bookmark icon again - the same toggle as on the
   curation card, so removing it here resets the icon there too. There is
   NO way to add a bookmark from this screen: bookmarks come from curation
   only. */

import { requireUser } from "@/lib/session";

/* PM 2026-12-27: always rendered fresh - a just-pressed bookmark must show
   on this screen without a refresh, so no caching of the list. */
export const dynamic = "force-dynamic";
import { bookmarkRows, currentUser, myRequests, pickWhyItFits, placeDetail } from "@/lib/store";
import { cityById } from "@/lib/cities";
import { BookmarksList, type BookmarkItem } from "./BookmarksList";

export default async function BookmarksPage() {
  await requireUser();
  /* PM 2026-12-17: bookmarked items are fetched FROM the database
     (saved_picks rows, each with the date-time it was bookmarked),
     merged with the in-memory ledger for rows not mirrored yet. */
  const saved = await bookmarkRows();
  const cityName = cityById(currentUser().cityId ?? "")?.name ?? "";

  return (
    <div className="wrap mid">
      <div className="page-head">
        <div>
          <h1 className="h1">Bookmarks</h1>
          {cityName && <p className="meta" style={{ margin: "2px 0 0" }}><span className="pill pill-neutral">📍 {cityName}</span></p>}
          {/* PM 2026-12-17: the duplicate empty-state line under the city
              name is removed - the "No bookmarks yet" card below says it. */}
          <p className="meta" style={{ margin: 0 }}>
            {saved.length > 0 && `${saved.length} saved ${saved.length === 1 ? "place" : "places"}`}
          </p>
        </div>
      </div>

      {saved.length === 0 ? (
        <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong className="h2">No bookmarks yet</strong>
          <span className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Tap the bookmark icon on any suggestion in the curation list on the Home page and it will
            appear here - with the date you bookmarked it and a note you can edit.
          </span>
        </div>
      ) : (
        /* Rows arrive newest-bookmark-first (savedPicks sorts by the
           ledger's save timestamp, latest first); the list paginates
           after five. The same information the curation card shows is
           looked up by place, so a rebuilt rail (renumbered pick ids)
           still finds it. */
        <BookmarksList items={await Promise.all(saved.map(async (pk) => {
          const placeId = pk.placeId ?? "";
          const pick = placeId
            ? myRequests().flatMap((r) => r.picks).find((p) => p.placeId === placeId)
            : undefined;
          /* PM 2026-12-23: the display name is the PLACE's own name, the
             way the curation card shows it - never a raw pick id or Google
             place id, which is what reached the screen when the snapshot
             name was missing. Resolved from the place record itself. */
          const looksLikeId = !pk.name || pk.name === pk.pickId || /^(pk-|ChIJ)/i.test(pk.name);
          const detail = placeId ? await placeDetail(placeId).catch(() => null) : null;
          const name = looksLikeId ? (detail?.name ?? pk.name) : pk.name;
          const categories = detail?.categories ?? pick?.categories ?? [];
          const item: BookmarkItem = {
            pickId: pk.pickId,
            name,
            categories,
            placeId: pk.placeId,
            at: pk.at,
            note: pk.note,
            pick: pick ? {
              reason: pick.reason,
              distanceM: pick.distanceM,
              travelTimeS: pick.travelTimeS,
              travelMode: pick.travelMode,
              travelTimeEstimated: pick.travelTimeEstimated,
              source: pick.source,
              whyItFits: pickWhyItFits(pick),
            } : null,
          };
          return item;
        }))} />
      )}
    </div>
  );
}
