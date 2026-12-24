/* The "Likes and dislikes" card's OWN edit screen. The card's Edit link
   comes here, not to the full /profile/edit form: this screen holds the
   section's two fields and their current values - Likes and Never
   suggest - and nothing else. Saving writes only those two. */

import Link from "next/link";
import { requireUser } from "@/lib/session";
import { meView, profile } from "@/lib/store";
import { saveLikesAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function ProfileEditLikesPage() {
  await requireUser();

  const m = meView();
  const p = profile();

  return (
    <div className="wrap narrow" style={{ gap: 16 }}>
      <Link href="/profile" className="back">← Profile</Link>
      <h1 className="h1" style={{ fontSize: 26 }}>Likes and dislikes</h1>

      <form action={saveLikesAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="field">
          Likes
          <input
            name="likes"
            className="input"
            defaultValue={m.interests.join(", ")}
            placeholder="For example: cooking, yoga, coffee"
          />
          <span className="muted" style={{ fontSize: 12 }}>
            Comma separated. Your likes shape what Curated for you suggests.
          </span>
        </label>

        <label className="field">
          Never suggest
          <input
            name="neverSuggest"
            className="input"
            defaultValue={p.absoluteNos.join(", ")}
            placeholder="For example: malls, crowded bars"
          />
          <span className="muted" style={{ fontSize: 12 }}>
            A hard filter: anything here never reaches a suggestion.
          </span>
        </label>

        <button type="submit" className="btn btn-slim-dark">Save</button>
      </form>
    </div>
  );
}
