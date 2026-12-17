/* S14b - Bookmarks (PM 2026-12-16: split from Rhythm into its own tab).

   Everything bookmarked on the curation cards lands here the moment it is
   bookmarked (the bookmark is place-keyed, so a rebuilt list keeps it).
   Each row shows the bookmarked date and an editable note ("why I saved
   this"). Delete is the bookmark icon again - the same toggle as on the
   curation card, so removing it here resets the icon there too. There is
   NO way to add a bookmark from this screen: bookmarks come from curation
   only. */

import Link from "next/link";
import { requireUser } from "@/lib/session";
import { feedbackAction } from "@/lib/actions";
import { bookmarkRows, currentUser } from "@/lib/store";
import { cityById } from "@/lib/cities";
import { stamp } from "@/lib/when";

export default async function BookmarksPage() {
  await requireUser();
  /* PM 2026-12-17: bookmarked items are fetched FROM the database
     (saved_picks rows, each with the date-time it was bookmarked),
     merged with the in-memory ledger for rows not mirrored yet. */
  const saved = await bookmarkRows();
  const cityName = cityById(currentUser().cityId ?? "")?.name ?? "";

  return (
    <div className="wrap mid">
      <Link href="/home" className="back">← Home</Link>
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
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {saved.map((pk) => {
            const placeId = pk.placeId ?? "";
            const note = pk.note;
            const at = pk.at ? pk.at : null;
            return (
              <div key={pk.pickId} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                  <strong className="h2" style={{ fontSize: 15 }}>{pk.name}</strong>
                  {/* Delete = the bookmark icon again, filled; the same toggle
                      resets the icon on the curation card too. Hover says so. */}
                  <form action={feedbackAction} style={{ marginLeft: "auto", display: "inline-flex" }}>
                    <input type="hidden" name="pickId" value={pk.pickId} />
                    <input type="hidden" name="action" value="unsave" />
                    <input type="hidden" name="back" value="/bookmarks" />
                    <button
                      type="submit"
                      title="Remove the bookmark (the icon on the curation card resets too)"
                      aria-label={`Remove the bookmark on ${pk.name}`}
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
                <span className="muted" style={{ fontSize: 12 }}>
                  Bookmarked on {at ? stamp(at) : "-"}
                </span>
                {/* The note: why this was bookmarked, editable in place. */}
                <form action={feedbackAction} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input type="hidden" name="pickId" value={pk.pickId} />
                  <input type="hidden" name="action" value="note" />
                  <input type="hidden" name="back" value="/bookmarks" />
                  <label className="field" style={{ fontSize: 13 }}>
                    Your note
                    <textarea
                      name="reason"
                      className="input"
                      rows={2}
                      maxLength={280}
                      defaultValue={note ?? ""}
                      placeholder="Why did you save this?"
                      style={{ resize: "vertical", width: "100%" }}
                    />
                  </label>
                  <div>
                    <button type="submit" className="btn2" style={{ fontSize: 12, minHeight: 30, padding: "0 12px" }}>
                      Save note
                    </button>
                  </div>
                </form>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
